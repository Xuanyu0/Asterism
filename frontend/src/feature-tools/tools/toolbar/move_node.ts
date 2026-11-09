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
import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { hasErrors } from '@/graph/utils/issue_guard'
import { moveNode } from '@my-project/graph-engine'
import { useRenderer } from '@/cytoscape/useRenderer'
import { previewMoveNode } from '@/feature-tools/preview/preview_engine'
import { onMove, onPointer } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import type { NodeId, NodePosition } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import type { ToolBindings, ToolId, Tool, ToolNotification } from '../../types'
import { TOP_TOOL } from '../../types'

/** 创建移动节点工具处理器。 */
export function useMoveNodeTool(): Tool {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { syncFromGraphData, getNodePosition, setOwnerClasses, toModelPosition } = useRenderer()
    const inputState = useInputState()
    const id: ToolId = 'move'

    // ── 命令式变量 ──
    /** 已拾取节点的 ID。 */
    let pickedNodeId: NodeId | null = null

    /** 最后已知的模型坐标（用于点击拾取时立即吸附）。 */
    let lastModelPos: NodePosition | null = null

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
        lastModelPos = null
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
        lastModelPos = null
    }

    // ── 交互语义 ──

    /** 当前指针命中的节点 id；拾取绑定据此定位目标。 */
    function currentTargetId(): string | null {
        return inputState.pointerState().targetId ?? null
    }

    /** 记录当前指针的模型坐标并返回；两组移动绑定共用。 */
    function recordPointer(): NodePosition {
        const modelPos = toModelPosition(inputState.pointerState().position)
        lastModelPos = modelPos
        return modelPos
    }

    function pickNode(nodeId: NodeId): void {
        const pos = getNodePosition(nodeId)
        if (!pos) return

        pickedNodeId = nodeId
        isPicked.value = true

        // 立即将节点吸附至当前光标位置并渲染预览
        if (lastModelPos) {
            applyPreviewMove(lastModelPos)
        } else {
            declareMoveVisuals(pickedNodeId, false)
        }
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

    // ── 放置尝试 ──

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

    // ── 绑定 ──

    const bindings: ToolBindings = new Map<string, readonly Binding[]>([
        [
            TOP_TOOL,
            [
                onPointer('left', 'click', {
                    hit: 'node',
                    run: () => {
                        const nid = currentTargetId()
                        if (nid !== null) pickNode(nid)
                    },
                }),
                onMove({
                    run: () => {
                        recordPointer()
                    },
                }),
            ],
        ],
        [
            'picked',
            [
                onPointer('left', 'click', { run: () => placeAttempt() }),
                onMove({
                    run: () => {
                        const modelPos = recordPointer()
                        if (pickedNodeId !== null) applyPreviewMove(modelPos)
                    },
                }),
            ],
        ],
    ])

    // ── 公开 API ──

    return {
        id,
        get isActive() {
            return isActive.value
        },
        activate,
        deactivate,
        bindings,
        subTool,
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
    }
}
