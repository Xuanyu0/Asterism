/**
 * 添加边工具：支持实/虚边和有向/无向边四种变体。
 *
 * @remarks
 * 1. 左键单击节点选择起点，之后单击其他节点经碰撞校验与语义 gate 后创建边；成功后保留起点，可继续加边。
 * 2. 悬停节点预览目标：预览边从出发节点生长到目标；悬停到边、空白、起点自身或不合法目标时清空预览并恢复真实图。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { gateEdgeAddition } from '@/graph/use-case/semantic_gate'
import { useRenderer } from '@/cytoscape/useRenderer'
import { buildGraphDataSizeStyles } from '@/cytoscape/utils/mapper-utils/size_styles'
import { previewAddEdge, previewAddEdgeGrowth } from '@/feature-tools/preview/preview_add_edge'
import { generateEdgeId } from '@my-project/graph-engine'

import type { AddEdgeGrowthPreview } from '@/feature-tools/preview/preview_add_edge'
import type { EventRuntimeData } from '@/input/types'
import type { EdgeData, GraphData, NodeId } from '@my-project/graph-engine'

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

/** 加边悬停时节点 / 边尺寸变化的过渡参数。 */
const SIZE_CHANGE_ANIMATION = { durationMs: 100, easing: 'ease-out' as const }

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
    const {
        syncFromGraphData,
        setOwnerClasses,
        clearAllPreviews,
        animateNodePosition,
        stopNodeAnimation,
        animateElementStyle,
    } = useRenderer()
    const id: ToolId = `add-${kind}-${direction}-edge`

    const isActive = ref(false)
    const sourceNodeId = ref<NodeId | null>(null)

    /** 当前预览的目标节点。非空即画布处于预览态；清空预览、提交成功与 deactivate 都会把它复位。 */
    const hoverTargetId = ref<NodeId | null>(null)

    /** 生长预览的透明端点 id；非空表示端点动画仍在或尚未清理。 */
    let growthEndpointId: NodeId | null = null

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

    /** 清除本工具施加的全部 class，画布若停留在预览图则切回真实图。 */
    function deactivate(): void {
        clearAllPreviews('add-edge')
        stopGrowthAnimation()

        if (hoverTargetId.value !== null) {
            hoverTargetId.value = null
            if (graphStore.graphView) {
                animateGraphDataSizes(graphStore.graphView)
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

    /** 清空预览并恢复真实图；source 高亮保留。没有预览态时为空操作。 */
    function clearHoverPreview(): void {
        if (hoverTargetId.value === null) return

        stopGrowthAnimation()

        if (graphStore.graphView) {
            animateGraphDataSizes(graphStore.graphView)
            syncFromGraphData(graphStore.graphView)
        }

        // source 仍选中：预览碰撞集合清空，source 高亮保留
        declareAddEdgeVisuals([])

        hoverTargetId.value = null
    }

    /** 按悬停命中渲染加边预览：命中节点且为合法目标时预览，其余（边 / 未识别 / 自身）清空。 */
    function previewTarget(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        const nodeId = hit.kind === 'node' ? hit.id : null
        if (nodeId === null || sourceNodeId.value === null || nodeId === sourceNodeId.value || !graphStore.graphView) {
            clearHoverPreview()
            return
        }

        if (nodeId === hoverTargetId.value) return

        const growth = previewAddEdgeGrowth(graphStore.graphView, {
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
        // 第一次点击：记录 source 并声明起点高亮
        if (sourceNodeId.value === null) {
            sourceNodeId.value = nodeId
            declareAddEdgeVisuals([])
            return
        }

        if (!graphStore.graphView) {
            return
        }

        // 不能自己连自己
        if (nodeId === sourceNodeId.value) {
            return
        }

        // 用预览层进行碰撞校验
        const { valid, sourceCollides, targetCollides } = previewAddEdge(graphStore.graphView, {
            sourceId: sourceNodeId.value,
            targetId: nodeId,
            kind,
            direction,
        })
        if (valid === false || sourceCollides || targetCollides) {
            return
        }

        const edge: EdgeData = {
            id: generateEdgeId(),
            graphId: graphStore.graphView.id,
            source: sourceNodeId.value,
            target: nodeId,
            kind,
            direction,
            label: '',
        }

        // 提交前语义 gate（端点 kind / 有向实边环）：命中则不提交并保持 source 选中
        const gate = gateEdgeAddition({ graph: graphStore.graphView, edge })
        if (gate.blocked) {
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
            stopGrowthAnimation()
            hoverTargetId.value = null
            // 起点保持选中：sourceNodeId 不清空，source 高亮由 owner class 表在同步后重放
        }
        // 失败后同样保持起点不变，可继续重试或添加下一条边
    }

    function applyHoverPreview(growth: AddEdgeGrowthPreview, targetId: NodeId): void {
        if (sourceNodeId.value === null) return

        stopGrowthAnimation()
        if (growth.endpointId !== null) {
            growthEndpointId = growth.endpointId
            setOwnerClasses('add-edge', [growth.endpointId], 'edge-preview-end')
        }
        animateGraphDataSizes(growth.previewGraph)
        syncFromGraphData(growth.previewGraph)

        const collidingNodeIds: NodeId[] = []
        if (growth.sourceCollides) {
            collidingNodeIds.push(sourceNodeId.value)
        }
        if (growth.targetCollides) {
            collidingNodeIds.push(targetId)
        }

        declareAddEdgeVisuals(collidingNodeIds)

        if (growthEndpointId !== null && growth.from !== null && growth.to !== null) {
            animateNodePosition(growthEndpointId, growth.from, growth.to, EDGE_GROWTH_DURATION_MS)
        }

        hoverTargetId.value = targetId
    }

    /** 声明目标图数据的尺寸过渡；随后由调用方同步该图。 */
    function animateGraphDataSizes(graphData: GraphData): void {
        animateElementStyle(buildGraphDataSizeStyles(graphData), SIZE_CHANGE_ANIMATION)
    }

    /** 停止生长端点动画并复位端点记录；无可停对象时静默。 */
    function stopGrowthAnimation(): void {
        if (growthEndpointId === null) return
        stopNodeAnimation(growthEndpointId)
        growthEndpointId = null
    }

    /**
     * 声明加边工具当前的视觉集合：source 高亮与碰撞标记各为一个整体集合。
     *
     * @param collidingNodeIds - 本次预览中碰撞的节点；无碰撞时传空数组以摘掉上一次的红框
     */
    function declareAddEdgeVisuals(collidingNodeIds: readonly NodeId[]): void {
        const sourceId = sourceNodeId.value

        setOwnerClasses('add-edge', sourceId === null ? [] : [sourceId], 'edge-source-target')
        setOwnerClasses('add-edge', collidingNodeIds, 'preview-collision')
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
