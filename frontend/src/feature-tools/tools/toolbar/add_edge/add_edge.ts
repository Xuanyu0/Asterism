/**
 * 添加边工具：支持实/虚边和有向/无向边四种变体。
 *
 * @remarks
 * 1. 左键单击节点选择起点，之后单击其他节点经碰撞校验与语义 gate 后创建边；成功后保留起点，可继续加边。
 * 2. 悬停节点预览目标：预览边从出发节点生长到目标；悬停到边、空白、起点自身或不合法目标时清空预览并恢复真实图。
 * 3. 候选、已选起点、生长端点与碰撞各占一个声明 owner，互不抹除。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { collectEdgeAdditionIssues, gateEdgeAddition } from '@/graph/use-case/semantic_gate'
import { useRenderer } from '@/cytoscape/useRenderer'
import {
    declareCandidateStyle,
    declareGraphSizeTransition,
    declarePlaceholderStyle,
    declareSelectedStyle,
    declareWarningStyle,
} from '@/feature-tools/capabilities/visual-effect/declare_styles'
import { previewAddEdge, previewAddEdgeGrowth } from '@/feature-tools/preview/preview_add_edge'
import { playNodeMotion } from '@/feature-tools/capabilities/visual-effect/motion_playback'
import { generateEdgeId } from '@my-project/graph-engine'

import type { AddEdgeGrowthPreview } from '@/feature-tools/preview/preview_add_edge'
import type { MotionPlayback } from '@/feature-tools/capabilities/visual-effect/motion_playback'
import type { EventRuntimeData } from '@/input/types'
import type { EdgeData, GraphId, NodeId, NodePosition } from '@my-project/graph-engine'

import type { ToolId, ToolHandler, ToolNotification } from '../../../types'

/** 添加边工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface AddEdgeToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 把观测命中的节点选为端点；已有端点时尝试连边，失败则保留端点以便重试。 */
    selectEndpointAtPointer(data: EventRuntimeData): void | Promise<void>
    /** 按悬停命中渲染加边预览；未命中节点、命中自身或不合法目标则清空预览。 */
    previewTarget(data: EventRuntimeData): void
    /** 清空预览并恢复真实图；已选端点的高亮保留。 */
    clearHoverPreview(): void
}

/** 预览边从出发节点生长到目标节点的固定时长。 */
const EDGE_GROWTH_DURATION_MS = 160

/** 本工具的各类视觉各占一个声明 owner，完整集合声明时互不干扰。 */
const CANDIDATE_OWNER = 'add-edge-candidate'
const SOURCE_OWNER = 'add-edge-source'
const GROWTH_OWNER = 'add-edge-growth'
const COLLISION_OWNER = 'add-edge-collision'
const SIZE_OWNER = 'add-edge-size'

/** 按 `kind:direction` 缓存的懒单例表；首次调用对应参数组合时才创建实例。 */
const singletons = new Map<string, AddEdgeToolAPI>()

/**
 * 获取按 `kind` 与 `direction` 缓存的添加边工具懒单例。
 *
 * @param kind - 边种类（real / virtual）
 * @param direction - 方向（directed / undirected）
 */
export function useAddEdgeTool(kind: 'real' | 'virtual', direction: 'directed' | 'undirected'): AddEdgeToolAPI {
    const key = `${kind}:${direction}`
    let instance = singletons.get(key)
    if (!instance) {
        instance = createAddEdgeTool(kind, direction)
        singletons.set(key, instance)
    }
    return instance
}

/**
 * 创建添加边工具实例；工厂供测试与多实例使用。
 *
 * @param kind - 边种类（real / virtual）
 * @param direction - 方向（directed / undirected）
 */
export function createAddEdgeTool(kind: 'real' | 'virtual', direction: 'directed' | 'undirected'): AddEdgeToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { syncFromGraphData, setNodePosition } = useRenderer()
    const id: ToolId = `add-${kind}-${direction}-edge`

    const isActive = ref(false)
    const sourceNodeId = ref<NodeId | null>(null)

    /** 当前预览的目标节点。非空即画布处于预览态；清空预览、提交成功与 deactivate 都会把它复位。 */
    const hoverTargetId = ref<NodeId | null>(null)

    /** 生长端点的位置播放句柄；null 表示未在播放。 */
    let growthPlayback: MotionPlayback | null = null

    /** 当前起点候选；null 表示没有。 */
    let sourceCandidateId: NodeId | null = null

    /** 提交前语义 gate（端点 kind / 环）命中的消息。null 表示无通知。 */
    const gateMessage = ref<string | null>(null)

    const cursorClass = computed<string | null>(() => {
        if (!isActive.value) return null
        return sourceNodeId.value !== null ? 'cursor-cell' : 'cursor-crosshair'
    })

    const notification = computed<ToolNotification | null>(() => {
        if (!isActive.value || gateMessage.value === null) return null

        return {
            visible: true,
            message: gateMessage.value,
            onCancel: () => {
                gateMessage.value = null
            },
        }
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    /** 撤销本工具的全部视觉声明，画布若停留在预览图则切回真实图。 */
    function deactivate(): void {
        sourceCandidateId = null
        revokeAddEdgeVisuals()
        stopGrowthPlayback()

        if (hoverTargetId.value !== null) {
            hoverTargetId.value = null
            if (graphStore.graphView) {
                declareGraphSizeTransition(SIZE_OWNER, graphStore.graphView)
                syncFromGraphData(graphStore.graphView)
            }
        }

        sourceNodeId.value = null
        gateMessage.value = null
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function selectEndpointAtPointer(data: EventRuntimeData): void | Promise<void> {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return
        return selectEndpoint(hit.id)
    }

    /** 清空预览、起点候选描边并恢复真实图。没有预览态时为空操作。 */
    function clearHoverPreview(): void {
        clearSourceCandidate()
        if (hoverTargetId.value === null) return

        stopGrowthPlayback()

        if (graphStore.graphView) {
            declareGraphSizeTransition(SIZE_OWNER, graphStore.graphView)
            syncFromGraphData(graphStore.graphView)
        }

        revokeHoverVisuals()

        hoverTargetId.value = null
    }

    /** 按悬停命中渲染加边预览：命中节点且为合法目标时预览，其余（边 / 未识别 / 自身）清空。 */
    function previewTarget(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        const nodeId = hit.kind === 'node' ? hit.id : null
        const graph = graphStore.graphView
        if (nodeId === null || !graph) {
            clearHoverPreview()
            return
        }

        if (sourceNodeId.value === null) {
            highlightSourceCandidate(nodeId)
            return
        }

        if (nodeId === sourceNodeId.value) {
            clearHoverPreview()
            return
        }

        if (nodeId === hoverTargetId.value) return

        // 调整预览前先做与提交一致的无副作用语义检查，不合法直接清掉旧预览
        const candidateEdge = buildCandidateEdge(graph.id, sourceNodeId.value, nodeId)

        if (collectEdgeAdditionIssues({ graph, edge: candidateEdge }).some((issue) => issue.severity === 'error')) {
            clearHoverPreview()
            return
        }

        const growth = previewAddEdgeGrowth(graph, {
            sourceId: sourceNodeId.value,
            targetId: nodeId,
            kind,
            direction,
        })

        if (growth.valid === false) {
            clearHoverPreview()
            return
        }

        applyHoverPreview(growth, nodeId)
    }

    // ── 交互语义 ──

    /**
     * 处理节点点击。第一次点击记录 source，第二次点击经碰撞与语义校验后创建边。
     *
     * @remarks
     * 1. 碰撞校验失败或任一端碰撞时忽略本次点击，sourceNodeId 保持可重试。
     * 2. 语义 gate（端点 kind / 环）命中时设置 notification 并忽略本次点击，sourceNodeId 保持可重试。
     */
    async function selectEndpoint(nodeId: NodeId): Promise<void> {
        // 第一次点击：清掉候选描边并记录 source
        if (sourceNodeId.value === null) {
            selectSource(nodeId)
            return
        }

        const graph = graphStore.graphView
        if (!graph) {
            return
        }

        // 不能自己连自己
        if (nodeId === sourceNodeId.value) {
            return
        }

        // 用预览层进行碰撞校验
        const { valid, sourceCollides, targetCollides } = previewAddEdge(graph, {
            sourceId: sourceNodeId.value,
            targetId: nodeId,
            kind,
            direction,
        })
        if (valid === false || sourceCollides || targetCollides) {
            return
        }

        const edge = buildCandidateEdge(graph.id, sourceNodeId.value, nodeId)

        // 提交前语义 gate（端点 kind / 有向实边环）：命中则清除预览并保持 source 选中
        const gate = gateEdgeAddition({ graph, edge })
        if (gate.blocked) {
            clearHoverPreview()
            gateMessage.value = gate.message
            return
        }

        gateMessage.value = null

        const validation = await operations.commitToCurrentGraph(
            [
                {
                    type: 'add_edge',
                    edge,
                },
            ],
            { source: id },
        )

        if (validation.valid) {
            stopGrowthPlayback()
            hoverTargetId.value = null
            // 起点保持选中：sourceNodeId 不清空
        }
        // 失败后同样保持起点不变，可继续重试或添加下一条边
    }

    function applyHoverPreview(growth: AddEdgeGrowthPreview, targetId: NodeId): void {
        if (sourceNodeId.value === null) return

        stopGrowthPlayback()

        declareGraphSizeTransition(SIZE_OWNER, growth.previewGraph)
        syncFromGraphData(growth.previewGraph)

        if (growth.endpointId !== null) {
            declarePlaceholderStyle(GROWTH_OWNER, [growth.endpointId], 'invisible', { motion: false })
        }

        const collidingNodeIds: NodeId[] = []
        if (growth.sourceCollides) {
            collidingNodeIds.push(sourceNodeId.value)
        }
        if (growth.targetCollides) {
            collidingNodeIds.push(targetId)
        }

        declareWarningStyle(COLLISION_OWNER, collidingNodeIds, 'node', { motion: false })

        if (growth.endpointId !== null && growth.from !== null && growth.to !== null) {
            startGrowthPlayback(growth.endpointId, growth.from, growth.to)
        }

        hoverTargetId.value = targetId
    }

    /** 点击起点：候选淡出，已选起点淡入。 */
    function selectSource(nodeId: NodeId): void {
        clearSourceCandidate()
        sourceNodeId.value = nodeId
        declareSelectedStyle(SOURCE_OWNER, [nodeId], 'source')
    }

    /** 悬停起点候选：声明蓝色描边。 */
    function highlightSourceCandidate(nodeId: NodeId): void {
        if (sourceCandidateId === nodeId) return

        clearSourceCandidate()
        declareCandidateStyle(CANDIDATE_OWNER, [nodeId], 'node')
        sourceCandidateId = nodeId
    }

    /** 离开起点候选：声明清除态，描边淡回基础。 */
    function clearSourceCandidate(): void {
        const nodeId = sourceCandidateId
        if (nodeId === null) return

        sourceCandidateId = null
        declareCandidateStyle(CANDIDATE_OWNER, [nodeId], 'node-clear')
    }

    /**
     * 从起点把生长端点播到终点。
     *
     * @remarks
     * 先落位到起点再开始播放；帧钩子只写视觉位置，不碰图数据与声明。
     *
     * @param endpointId - 生长端点节点 ID
     * @param from - 起点（模型坐标）
     * @param to - 终点（模型坐标）
     */
    function startGrowthPlayback(endpointId: NodeId, from: NodePosition, to: NodePosition): void {
        setNodePosition(endpointId, from)
        growthPlayback = playNodeMotion(from, to, {
            durationMs: EDGE_GROWTH_DURATION_MS,
            easing: 'ease-out',
            onFrame: (position) => {
                setNodePosition(endpointId, position)
            },
            onDone: () => {
                growthPlayback = null
            },
        })
    }

    /** 停止生长端点播放并复位句柄；无可停对象时静默。 */
    function stopGrowthPlayback(): void {
        if (growthPlayback === null) return
        growthPlayback.cancel()
        growthPlayback = null
    }

    /** 撤销预览期间的两项声明：生长端点占位与碰撞警示。 */
    function revokeHoverVisuals(): void {
        declarePlaceholderStyle(GROWTH_OWNER, [], 'invisible', { motion: false })
        declareWarningStyle(COLLISION_OWNER, [], 'node', { motion: false })
    }

    /** 构造待添加的候选边；悬停预览与提交共用。 */
    function buildCandidateEdge(graphId: GraphId, sourceId: NodeId, targetId: NodeId): EdgeData {
        return {
            id: generateEdgeId(),
            graphId,
            source: sourceId,
            target: targetId,
            kind,
            direction,
            label: '',
        }
    }

    /** 撤销本工具的全部声明。 */
    function revokeAddEdgeVisuals(): void {
        declareCandidateStyle(CANDIDATE_OWNER, [], 'node')
        declareSelectedStyle(SOURCE_OWNER, [], 'source')
        revokeHoverVisuals()
    }

    function subTool(): string | null {
        return null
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
        selectEndpointAtPointer,
        previewTarget,
        clearHoverPreview,

        // ── 视图消费 ──
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
    }
}
