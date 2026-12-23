/**
 * 移动节点工具：实现拾取放置交互（pick-and-place）。
 *
 * @remarks
 * 1. 两种子工具：`null`（待拾取）与 `picked`（已拾取）；`subTool()` 由 `isPicked` 派生。
 * 2. 待拾取时单击节点即拾取，节点跟随光标；已拾取时单击（任意命中）触发放置尝试。
 * 3. 跟手用的模型坐标直接读观测里的 `modelPosition`，不回读输入状态、不调渲染层换算。
 * 4. 放置碰撞时红色边框并弹 notification，保持已拾取；中间位置不写 GraphData，走 preview_move_node 整图 sync 预览（性能：跟随的预览刷新按 rAF 帧合并，同一帧只应用最新指针位置）。
 * 5. 拾取当刻直接读事件携带的模型坐标，不依赖此前的移动事件；放置同样以按压坐标为准。
 * 6. 预览期间以独立 owner 声明图数据尺寸，退出预览时撤销，露出已提交图的尺寸声明。
 */

import { ref, computed, nextTick } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { hasErrors } from '@/graph/utils/issue_guard'
import { moveNode } from '@my-project/graph-engine'
import { useRenderer } from '@/cytoscape/useRenderer'
import { playNodeMotion, NODE_GLIDE_DURATION_MS } from '@/feature-tools/capabilities/visual-effect/motion_playback'
import {
    clearGraphSizeTransition,
    declareGraphSizeTransition,
    declarePickedStyle,
    declareWarningStyle,
} from '@/feature-tools/capabilities/visual-effect/declare_styles'
import { previewMoveNode, previewMoveNodeStep } from '@/feature-tools/preview/preview_move_node'

import type { EventRuntimeData } from '@/input/types'
import type { GraphData, NodeId, NodePosition } from '@my-project/graph-engine'
import type { MotionPlayback } from '@/feature-tools/capabilities/visual-effect/motion_playback'

import type { ToolId, ToolHandler, ToolNotification } from '../../../types'

/** 移动节点工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface MoveNodeToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 拾取观测命中的节点，进入 picked 子工具；未命中节点则保持原状。 */
    pickAtPointer(data: EventRuntimeData): void
    /** 已拾取时让节点跟随观测的模型坐标并刷新预览；未拾取时为空操作。 */
    followPicked(data: EventRuntimeData): void
    /** 尝试把已拾取节点落在本次按压坐标：碰撞则提示并保持拾取，通过则写入图数据。 */
    placeAttempt(data: EventRuntimeData): Promise<void>
}

/** 预览尺寸声明的 owner；撤销后露出已提交图的尺寸声明。 */
const SIZE_OWNER = 'move-size'

/** 放置碰撞时的通知文案。 */
const COLLISION_NOTIFICATION = '节点在目标位置与已有节点碰撞，无法放置。'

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
    const { syncFromGraphData, getNodePosition } = useRenderer()
    const id: ToolId = 'move'

    // ── 命令式变量 ──
    /** 已拾取节点的 ID。 */
    let pickedNodeId: NodeId | null = null

    /** 进行中的位移播放（拾取吸附或取消回弹）；null 表示无播放。 */
    let nodeMotion: MotionPlayback | null = null

    /** 拾取期复用的工作图：首次拾取时克隆一次，后续跟随帧在其上滚动施加移动预览，避免每帧克隆整图。 */
    let workingGraph: GraphData | null = null

    /** 已调度但尚未执行的跟随预览帧句柄；性能：同帧内多次指针移动复用同一个帧调度。 */
    let followFrameHandle: number | null = null

    /** 待执行帧使用的最近一次指针模型坐标；合帧期间只保留最新值。 */
    let pendingFollowPosition: NodePosition | null = null

    // ── 响应式状态 ──
    const isActive = ref(false)
    const isPicked = ref(false)
    const collisionMessage = ref<string | null>(null)

    // ── 计算属性 ──
    const cursorClass = computed<string | null>(() => {
        if (!isActive.value) return null
        return !isPicked.value ? 'cursor-grab' : 'cursor-grabbing'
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
        stopNodeMotion()
        cancelPendingFollowPreview()
        workingGraph = null
        isActive.value = true
        isPicked.value = false
        pickedNodeId = null
        collisionMessage.value = null
    }

    function deactivate(): void {
        // cancelPick 会清空视觉集合，并把画布切回真实图
        if (isPicked.value) {
            cancelPick()
        }

        // 工具已停用：丢弃未完成的回弹补间与待执行跟随帧，直接收敛到真实图
        stopNodeMotion()
        cancelPendingFollowPreview()
        workingGraph = null
        clearGraphSizeTransition(SIZE_OWNER)
        revokeVisuals()
        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }

        isActive.value = false
        isPicked.value = false
        pickedNodeId = null
        collisionMessage.value = null
    }

    // ── 供绑定表使用 ──

    function pickAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return

        // 点击当刻读观测的模型坐标：拾取即吸附到光标，不依赖之前的移动事件
        pickNode(hit.id, data.pointer.modelPosition)
    }

    /** 已拾取时记录最新指针位置并按帧合并刷新预览；未拾取时为空操作。 */
    function followPicked(data: EventRuntimeData): void {
        if (pickedNodeId === null) return

        // 播放进行中：只把目标点换成最新指针，落位由帧钩子负责，避免两路同时写位置
        if (nodeMotion !== null) {
            nodeMotion.retarget(data.pointer.modelPosition)
            return
        }

        scheduleFollowPreview(data.pointer.modelPosition)
    }

    /** 在本按压坐标尝试放置节点。 */
    async function placeAttempt(data: EventRuntimeData): Promise<void> {
        if (!graphStore.graphView || pickedNodeId === null) {
            return
        }

        // 落点只认本次按压坐标：先停掉进行中的拾取 / 回弹滑行与待执行跟随帧，避免补间/旧帧改写预览
        stopNodeMotion()
        cancelPendingFollowPreview()
        const desiredPosition = { x: data.pointer.modelPosition.x, y: data.pointer.modelPosition.y }

        // 预览、碰撞校验与提交统一用按压坐标
        const preview = previewMoveNode(graphStore.graphView, pickedNodeId, desiredPosition)
        workingGraph = preview.previewGraph
        showPreviewGraph(preview.previewGraph)
        declareMoveVisuals(pickedNodeId, preview.collides)

        // 调引擎 moveNode 生成提交操作
        const result = moveNode({
            nodeId: pickedNodeId,
            desiredPosition,
            allNodes: graphStore.graphView.nodes,
            nodeRadiusOverrides: computeNodeRadiusOverrides(graphStore.graphView),
        })

        // 有碰撞，拒绝放置
        if (preview.collides || hasErrors(result.issues)) {
            collisionMessage.value = COLLISION_NOTIFICATION
            return
        }

        // 无碰撞，写入 GraphData
        const validation = await operations.commitToCurrentGraph(result.operations, {
            source: id,
        })

        if (validation.valid) {
            stopNodeMotion()
            cancelPendingFollowPreview()
            workingGraph = null
            clearMoveVisuals(pickedNodeId)

            pickedNodeId = null
            isPicked.value = false
            collisionMessage.value = null

            // 等 projection watch 用新图刷新 graph-size 声明后再撤销预览尺寸，避免回退到旧图尺寸
            await nextTick()
            if (pickedNodeId === null) {
                clearGraphSizeTransition(SIZE_OWNER)
            }
        }
    }

    // ── 私有交互语义 ──

    function pickNode(nodeId: NodeId, pointerModelPos: NodePosition): void {
        const pos = getNodePosition(nodeId)
        if (!pos) return

        pickedNodeId = nodeId
        isPicked.value = true

        // 拾取当刻不直接落位：从原位补间滑向指针，避免节点瞬移
        startPickMotion(pos, pointerModelPos)
    }

    function applyPreviewMove(pos: NodePosition): void {
        if (!graphStore.graphView || pickedNodeId === null) return

        // 性能：复用拾取期工作图增量步进，避免跟随帧逐帧克隆整图并从头结算
        const { previewGraph, collides } =
            workingGraph === null
                ? previewMoveNode(graphStore.graphView, pickedNodeId, pos)
                : previewMoveNodeStep(workingGraph, pickedNodeId, pos)
        workingGraph = previewGraph

        showPreviewGraph(previewGraph)
        declareMoveVisuals(pickedNodeId, collides)
    }

    /** 取消尚未执行的跟随预览帧与待应用位置。 */
    function cancelPendingFollowPreview(): void {
        if (followFrameHandle !== null) {
            cancelAnimationFrame(followFrameHandle)
            followFrameHandle = null
        }
        pendingFollowPosition = null
    }

    /** 调度一帧跟随预览：性能上把同帧的多次指针移动合并为一次预览与同步。 */
    function scheduleFollowPreview(position: NodePosition): void {
        pendingFollowPosition = position
        if (followFrameHandle !== null) return
        followFrameHandle = requestAnimationFrame(flushFollowPreview)
    }

    /** 跟随预览帧回调：只应用最近一次指针位置，避免同帧重复计算与渲染。 */
    function flushFollowPreview(): void {
        followFrameHandle = null
        const position = pendingFollowPosition
        pendingFollowPosition = null
        if (position === null || pickedNodeId === null) return
        applyPreviewMove(position)
    }

    /** 先声明预览图尺寸再同步投影，保证边宽随预览位置实时更新。 */
    function showPreviewGraph(previewGraph: GraphData): void {
        declareGraphSizeTransition(SIZE_OWNER, previewGraph, { motion: false })
        syncFromGraphData(previewGraph)
    }

    /** 撤销预览尺寸声明并把画布切回已提交的真实图。 */
    function restoreCommittedGraph(graph: GraphData): void {
        clearGraphSizeTransition(SIZE_OWNER)
        syncFromGraphData(graph)
    }

    // ── 取消拾取 ──

    /** 取消当前拾取：节点沿补间滑回真实位置，再切回真实图。 */
    function cancelPick(): void {
        if (pickedNodeId === null) return

        stopNodeMotion()
        cancelPendingFollowPreview()
        workingGraph = null

        const graph = graphStore.graphView
        const nodeId = pickedNodeId
        const from = getNodePosition(nodeId)

        clearMoveVisuals(nodeId)

        pickedNodeId = null
        isPicked.value = false
        collisionMessage.value = null

        if (!graph) {
            clearGraphSizeTransition(SIZE_OWNER)
            return
        }

        if (!from) {
            restoreCommittedGraph(graph)
            return
        }

        startReturnMotion(graph, nodeId, from)
    }

    // ── 私有辅助：视觉声明 ──

    /**
     * 声明移动工具当前的视觉集合：拾取与碰撞警示各占一个 owner。
     *
     * @remarks
     * 未拾取 / 未碰撞时对应集合为空，空声明会撤销上一次的样式。
     *
     * @param pickedId - 当前拾取节点；null 表示未拾取
     * @param collides - 当前预览位置是否碰撞
     */
    function declareMoveVisuals(pickedId: NodeId | null, collides: boolean): void {
        const pickedIds = pickedId === null ? [] : [pickedId]

        declarePickedStyle('move', pickedIds, 'node')
        declareWarningStyle('move-collision', collides ? pickedIds : [], 'node', { motion: false })
    }

    /** 放置或取消后声明拾取清除态，让节点透明度淡回。 */
    function clearMoveVisuals(nodeId: NodeId): void {
        declarePickedStyle('move', [nodeId], 'node-clear')
        declareWarningStyle('move-collision', [], 'node', { motion: false })
    }

    /** 撤销本工具施加的全部视觉声明。 */
    function revokeVisuals(): void {
        declarePickedStyle('move', [], 'node')
        declareWarningStyle('move-collision', [], 'node', { motion: false })
    }

    /** 当前子工具名：拾取状态是它的派生来源。 */
    function subTool(): string | null {
        return isPicked.value ? 'picked' : null
    }

    // ── 私有辅助：位移播放 ──

    /**
     * 启动拾取播放：在时长内把节点从原位滑到指针。
     *
     * @remarks
     * 补间期间指针移动只更新目标点，落位由预览引擎逐帧计算；工作图只在播放开始时克隆一次。
     *
     * @param from - 节点当前模型坐标
     * @param to - 拾取当刻的指针模型坐标
     */
    function startPickMotion(from: NodePosition, to: NodePosition): void {
        stopNodeMotion()

        const graph = graphStore.graphView
        const nodeId = pickedNodeId
        if (!graph || nodeId === null) return

        // 拾取反馈立即生效：不等到补间首帧
        declareMoveVisuals(nodeId, false)

        workingGraph = structuredClone(graph)

        nodeMotion = playNodeMotion(from, to, {
            durationMs: NODE_GLIDE_DURATION_MS,
            easing: 'ease-out',
            onFrame: (position) => {
                const current = workingGraph
                if (current === null) return
                const { previewGraph, collides } = previewMoveNodeStep(current, nodeId, position)
                workingGraph = previewGraph
                showPreviewGraph(previewGraph)
                declareMoveVisuals(nodeId, collides)
            },
            onDone: () => {
                nodeMotion = null
            },
        })
    }

    /**
     * 取消拾取后把节点滑回真实位置，再切回真实图。
     *
     * @remarks
     * 回弹只做视觉，工具状态在启动播放前已清空；播放结束统一同步一次真实图。
     * 工作图只在播放开始时克隆一次。
     *
     * @param graph - 真实图快照
     * @param nodeId - 被拾取节点
     * @param from - 弹回起点（当前预览位置）
     */
    function startReturnMotion(graph: GraphData, nodeId: NodeId, from: NodePosition): void {
        const realNode = graph.nodes.find((node) => node.id === nodeId)
        const to = realNode?.position
        if (!to) {
            restoreCommittedGraph(graph)
            return
        }

        let returnGraph = structuredClone(graph)

        nodeMotion = playNodeMotion(from, to, {
            durationMs: NODE_GLIDE_DURATION_MS,
            easing: 'ease-out',
            onFrame: (position) => {
                const { previewGraph } = previewMoveNodeStep(returnGraph, nodeId, position)
                returnGraph = previewGraph
                showPreviewGraph(previewGraph)
            },
            onDone: () => {
                nodeMotion = null
                if (graphStore.graphView) {
                    restoreCommittedGraph(graphStore.graphView)
                } else {
                    clearGraphSizeTransition(SIZE_OWNER)
                }
            },
        })
    }

    /** 结束当前播放；重复调用安全。 */
    function stopNodeMotion(): void {
        nodeMotion?.cancel()
        nodeMotion = null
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
