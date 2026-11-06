/**
 * 说明：
 *
 *     添加边工具处理器。支持实/虚边和有向/无向边四种变体。
 *
 * 总体结构：
 *
 *     useAddEdgeTool(kind, direction) → ToolHandler
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { gateEdgeAddition } from '@/graph/use-case/semantic_gate'
import { useRenderer } from '@/cytoscape/useRenderer'
import { previewAddEdge } from '@/feature-tools/preview/preview_engine'
import { generateEdgeId } from '@my-project/graph-engine'

import type { EdgeData, GraphData, NodeId } from '@my-project/graph-engine'

import type { ToolId, ToolHandler, ToolNotification } from '../../types'

export function useAddEdgeTool(kind: 'real' | 'virtual', direction: 'directed' | 'undirected'): ToolHandler {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { syncFromGraphData, setOwnerClasses, clearAllPreviews } = useRenderer()
    const id: ToolId = `add-${kind}-${direction}`

    const isActive = ref(false)
    const sourceNodeId = ref<NodeId | null>(null)

    /** 当前预览的目标节点。非空 = 画布处于预览态；供 hover 离开 / 提交成功 / deactivate 复位，deactivate 据此判断是否切回真实图。 */
    const hoverTargetId = ref<NodeId | null>(null)

    /** 提交前语义 gate（端点 kind / 环）命中的消息。null = 无通知。 */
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

    /**
     * 说明：
     *
     *     取消激活工具。清除本工具施加的全部 class，画布若停留在预览图则切回真实图。
     *
     * 调用契约：
     *
     *     1. deactivate 本身不修改 graphView，
     *        watch(graphView) 不会触发——仅预览态需要手动 sync 切回真实图。
     */
    function deactivate(): void {
        clearAllPreviews('add-edge')

        if (hoverTargetId.value !== null) {
            hoverTargetId.value = null
            if (graphStore.graphView) {
                syncFromGraphData(graphStore.graphView)
            }
        }

        sourceNodeId.value = null
        gateMessage.value = null
        isActive.value = false
    }

    // ── 画布事件 ──

    /**
     * 说明：
     *
     *     处理节点悬停。source 已选中且悬停到非自身节点时，渲染加边预览图并施加碰撞高亮。
     *
     * 调用契约：
     *
     *     1. source 未选中或悬停自身 → 跳过（不把自己当目标）。
     */
    function onNodeHover(nodeId: NodeId): void {
        if (sourceNodeId.value === null) return
        if (nodeId === sourceNodeId.value) return
        if (!graphStore.graphView) return

        const { previewGraph, valid, sourceCollides, targetCollides } = previewAddEdge(graphStore.graphView, {
            sourceId: sourceNodeId.value,
            targetId: nodeId,
            kind,
            direction,
        })

        if (valid === false) return

        applyHoverPreview(previewGraph, nodeId, sourceCollides, targetCollides)
    }

    /**
     * 说明：
     *
     *     处理节点悬停离开。切回真实图并重施 source 高亮（source 仍选中）。
     */
    function onNodeHoverOut(_nodeId: NodeId): void {
        // 没有选中起始节点时跳过渲染同步
        if (hoverTargetId.value === null) return

        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }

        // source 仍选中——预览碰撞集合清空，source 高亮保留
        declareAddEdgeVisuals([])

        hoverTargetId.value = null
    }

    /**
     * 说明：
     *
     *     处理节点点击。第一次点击记录 source，第二次点击碰撞 + 语义校验通过后创建边。
     *
     * 调用契约：
     *
     *     1. 碰撞校验失败或任一端碰撞 → 忽略点击，sourceNodeId 保持可重试。
     *     2. 语义 gate（端点 kind / 环）命中 → 设 notification + 忽略点击，sourceNodeId 保持可重试。
     *     3. Graph.vue 内的 watch(graphView) 会自动触发 syncFromGraphData 同步真实图，无需手动 sync。
     */
    async function onNodeClick(nodeId: NodeId): Promise<void> {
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

        // 提交前语义 gate（端点 kind / 有向实边环）：命中则不提交并保持 source 选中，便于用户改选目标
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
            clearAllPreviews('add-edge')
            hoverTargetId.value = null
            sourceNodeId.value = null
        }
        // 失败后保持源节点不变，可继续添加下一条边
    }

    function applyHoverPreview(
        previewGraph: GraphData,
        targetId: NodeId,
        sourceCollides: boolean,
        targetCollides: boolean,
    ): void {
        if (sourceNodeId.value === null) return

        syncFromGraphData(previewGraph)

        const collidingNodeIds: NodeId[] = []
        if (sourceCollides) {
            collidingNodeIds.push(sourceNodeId.value)
        }
        if (targetCollides) {
            collidingNodeIds.push(targetId)
        }

        declareAddEdgeVisuals(collidingNodeIds)

        hoverTargetId.value = targetId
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

    const handler: ToolHandler = {
        id,
        get isActive() {
            return isActive.value
        },
        activate,
        deactivate,
        onNodeClick,
        onNodeHover,
        onNodeHoverOut,
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
    }
    return handler
}
