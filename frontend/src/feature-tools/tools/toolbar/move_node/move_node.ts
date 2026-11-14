/**
 * 移动节点工具：实现拾取放置交互（pick-and-place）。
 *
 * @remarks
 * 1. 两种子工具：`null`（待拾取）与 `picked`（已拾取）；`subTool()` 由 `isPicked` 派生。
 * 2. 待拾取单击节点 → 拾取，节点跟随光标；已拾取单击（任意命中）→ 放置尝试。
 * 3. 跟手来自移动绑定：指针位置经 `useRenderer().toModelPosition` 换算为模型坐标。
 * 4. 放置碰撞 → 红色高亮 + notification，保持已拾取；中间位置不写 GraphData，走 preview_engine 整图 sync 预览。
 * 5. 两组都声明移动绑定：空闲时也要记录指针模型坐标，拾取瞬间才能立即吸附。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { hasErrors } from '@/graph/utils/issue_guard'
import { moveNode } from '@my-project/graph-engine'
import { useRenderer } from '@/cytoscape/useRenderer'
import { previewMoveNode } from '@/feature-tools/preview/preview_engine'
import { useInputState } from '@/input/input_state'

import type { NodeId, NodePosition } from '@my-project/graph-engine'

import type { ToolId, ToolHandler, ToolNotification } from '../../../types'

/** 移动节点工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface MoveNodeToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 拾取指针下的节点，进入 picked 子工具；未命中节点则上报并保持原状。 */
    pickAtPointer(): void
    /** 已拾取时让节点跟随指针并刷新预览；未拾取时为空操作。 */
    followPicked(): void
    /** 尝试把已拾取节点落在当前位置：碰撞则提示并保持拾取，通过则写入图数据。 */
    placeAttempt(): Promise<void>
}

let singleton: MoveNodeToolAPI | null = null

/** 获取移动节点工具的全局懒单例，首次调用时经 createMoveNodeTool 创建。 */
export function useMoveNodeTool(): MoveNodeToolAPI {
    if (!singleton) {
        singleton = createMoveNodeTool()
    }
    return singleton
}

/** 创建移动节点工具实例；工厂供测试与多实例使用。 */
export function createMoveNodeTool(): MoveNodeToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { syncFromGraphData, getNodePosition, setOwnerClasses, toModelPosition } = useRenderer()
    const inputState = useInputState()
    const id: ToolId = 'move'

    // ── 命令式变量 ──
    /** 已拾取节点的 ID。 */
    let pickedNodeId: NodeId | null = null

    // ── 响应式状态 ──
    const isActive = ref(false)
    const isPicked = ref(false)
    const collisionMessage = ref<string | null>(null)

    // ── 计算属性 ──
    const cursorClass = computed<string | null>(() => {
        if (!isActive.value) return null
        return !isPicked.value ? 'cursor-crosshair' : null
    })

    const notification = computed<ToolNotification | null>(() => {
        if (!isActive.value || collisionMessage.value === null) return null

        return {
            visible: true,
            message: collisionMessage.value,
            onCancel: cancelPick,
        }
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
        isPicked.value = false
        pickedNodeId = null
        collisionMessage.value = null
    }

    function deactivate(): void {
        // cancelPick 内部清空视觉集合 + syncFromGraphData(真实GraphData)
        if (isPicked.value) {
            cancelPick()
        }

        isActive.value = false
        isPicked.value = false
        pickedNodeId = null
        collisionMessage.value = null
    }

    // ── 供绑定表使用 ──

    function pickAtPointer(): void {
        const nodeId = targetIdAtPointer('node')
        if (nodeId === null) return

        // 点击当刻读指针位置：拾取即吸附到光标，不依赖之前的移动事件
        pickNode(nodeId, toModelPosition(inputState.pointerState().position))
    }

    function followPicked(): void {
        if (pickedNodeId === null) return
        applyPreviewMove(toModelPosition(inputState.pointerState().position))
    }

    /** 在当前光标位置尝试放置节点。 */
    async function placeAttempt(): Promise<void> {
        if (!graphStore.graphView || pickedNodeId === null) {
            return
        }

        const currentPos = getNodePosition(pickedNodeId)
        if (!currentPos) {
            return
        }

        const desiredPosition = { x: currentPos.x, y: currentPos.y }

        // 调引擎 moveNode 做碰撞检测
        const result = moveNode({
            nodeId: pickedNodeId,
            desiredPosition,
            allNodes: graphStore.graphView.nodes,
            nodeRadiusOverrides: computeNodeRadiusOverrides(graphStore.graphView),
        })

        // 有碰撞 → 拒绝放置
        if (hasErrors(result.issues)) {
            declareMoveVisuals(pickedNodeId, true)
            collisionMessage.value = '节点在目标位置与已有节点碰撞，无法放置。'
            return
        }

        // 无碰撞 → 写入 GraphData
        const validation = await operations.commitToCurrentGraph(result.operations, {
            source: id,
        })

        if (validation.valid) {
            declareMoveVisuals(null, false)

            pickedNodeId = null
            isPicked.value = false
            collisionMessage.value = null
        }
    }

    // ── 私有交互语义 ──

    function pickNode(nodeId: NodeId, pointerModelPos: NodePosition): void {
        const pos = getNodePosition(nodeId)
        if (!pos) return

        pickedNodeId = nodeId
        isPicked.value = true

        // 立即将节点吸附至当前光标位置并渲染预览
        applyPreviewMove(pointerModelPos)
    }

    function applyPreviewMove(pos: NodePosition): void {
        if (!graphStore.graphView || pickedNodeId === null) return

        const { previewGraph, collides } = previewMoveNode(graphStore.graphView, pickedNodeId, pos)

        syncFromGraphData(previewGraph)
        declareMoveVisuals(pickedNodeId, collides)
    }

    // ── 取消拾取 ──

    /** 取消当前拾取，弹回节点到真实图位置。 */
    function cancelPick(): void {
        if (pickedNodeId === null) return

        declareMoveVisuals(null, false)
        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }

        pickedNodeId = null
        isPicked.value = false
        collisionMessage.value = null
    }

    // ── 私有辅助：视觉声明 ──

    /**
     * 声明移动工具当前的视觉集合。
     *
     * @remarks
     * 两个 class 各自声明为一个整体集合：未拾取 / 未碰撞时该集合为空，空集合声明会摘掉上一次预览留下的 class。
     *
     * @param pickedId - 当前拾取节点；null 表示未拾取
     * @param collides - 当前预览位置是否碰撞
     */
    function declareMoveVisuals(pickedId: NodeId | null, collides: boolean): void {
        const pickedIds = pickedId === null ? [] : [pickedId]

        setOwnerClasses('move', pickedIds, 'move-picked')
        setOwnerClasses('move', collides ? pickedIds : [], 'preview-collision')
    }

    /** 当前子工具名：拾取状态是它的派生来源。 */
    function subTool(): string | null {
        return isPicked.value ? 'picked' : null
    }

    // ── 私有辅助 ──

    // 命中种类不符或缺 id 时走开发者通道上报，不让命令静默失败
    function targetIdAtPointer(expected: 'node' | 'edge'): string | null {
        const { hit, targetId } = inputState.pointerState()
        if (hit !== expected || !targetId) {
            reportToolHandlerRejection(id, new Error(`命令需要命中 ${expected}，实际 hit=${hit}、id=${targetId}`))
            return null
        }
        return targetId
    }

    // ── 公开 API ──

    return {
        // ── 生命周期 ──
        id,
        get isActive() {
            return isActive.value
        },
        activate,
        deactivate,
        subTool,

        // ── 供绑定表使用 ──
        pickAtPointer,
        followPicked,
        placeAttempt,

        // ── 视图消费 ──
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
    }
}
