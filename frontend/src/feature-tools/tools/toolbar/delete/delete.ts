/**
 * 删除工具：悬停高亮目标，单击即删除。
 *
 * @remarks
 * 1. 指针悬停节点或边时立刻施加红色高亮；移出元素或悬停空白时淡回基础样式。
 * 2. 单击命中的节点或边即执行删除，无需二次确认。
 * 3. 按 deriveNodeForm 分发：抽象节点走 deleteAbstractNode 递归删除整棵子图树，非抽象节点走普通 delete_node。
 * 4. 悬停态经效果族声明：本工具只给出目标元素与变体，样式值集中在效果定义。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { declareSelectedStyle } from '@/feature-tools/capabilities/visual-effect/declare_styles'

import { deleteAbstractNode, deriveNodeForm } from '@my-project/graph-engine'

import type { EventRuntimeData } from '@/input/types'
import type { NodeId, EdgeId } from '@my-project/graph-engine'

import type { ToolId, ToolHandler } from '../../../types'

/** 删除工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface DeleteToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 节点悬停：红色高亮该节点。 */
    highlightNodeAtPointer(data: EventRuntimeData): void
    /** 边悬停：红色高亮该边。 */
    highlightEdgeAtPointer(data: EventRuntimeData): void
    /** 悬停空白：清除高亮。 */
    clearHoverHighlight(): void
    /** 节点单击：立即删除该节点。 */
    deleteNodeAtPointer(data: EventRuntimeData): void | Promise<void>
    /** 边单击：立即删除该边。 */
    deleteEdgeAtPointer(data: EventRuntimeData): void | Promise<void>
}

let singleton: DeleteToolAPI | null = null

/** 获取删除工具的全局懒单例，首次调用时经 createDeleteTool 创建。 */
export function useDeleteTool(): DeleteToolAPI {
    if (!singleton) {
        singleton = createDeleteTool()
    }
    return singleton
}

/** 创建删除工具实例；工厂供测试与多实例使用。 */
export function createDeleteTool(): DeleteToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const id: ToolId = 'delete'

    const isActive = ref(false)

    /** 当前高亮目标；null 表示没有。用于离开时声明清除态。 */
    let hoveredTarget: { kind: 'node'; id: NodeId } | { kind: 'edge'; id: EdgeId } | null = null

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-pointer' : null
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        // 工具停用：直接撤销高亮声明，不再播放淡回过渡
        declareSelectedStyle('delete', [], 'node')
        hoveredTarget = null
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function highlightNodeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return
        if (hoveredTarget?.kind === 'node' && hoveredTarget.id === hit.id) return

        clearHoverHighlight()
        declareSelectedStyle('delete', [hit.id], 'node', { danger: true })
        hoveredTarget = { kind: 'node', id: hit.id }
    }

    function highlightEdgeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'edge') return
        if (hoveredTarget?.kind === 'edge' && hoveredTarget.id === hit.id) return

        clearHoverHighlight()
        declareSelectedStyle('delete', [hit.id], 'edge', { danger: true })
        hoveredTarget = { kind: 'edge', id: hit.id }
    }

    function clearHoverHighlight(): void {
        if (hoveredTarget?.kind === 'node') {
            declareSelectedStyle('delete', [hoveredTarget.id], 'node-clear')
        } else if (hoveredTarget?.kind === 'edge') {
            declareSelectedStyle('delete', [hoveredTarget.id], 'edge-clear')
        }

        hoveredTarget = null
    }

    function deleteNodeAtPointer(data: EventRuntimeData): void | Promise<void> {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return
        return executeDeleteNode(hit.id)
    }

    function deleteEdgeAtPointer(data: EventRuntimeData): void | Promise<void> {
        const hit = data.pointer.hit
        if (hit.kind !== 'edge') return
        return executeDeleteEdge(hit.id)
    }

    // ── 交互语义 ──

    async function executeDeleteNode(nodeId: NodeId): Promise<void> {
        clearHoverHighlight()

        const graphView = graphStore.graphView
        if (!graphView) return

        const node = graphView.nodes.find((n) => n.id === nodeId)
        if (!node) return // 防御：节点已不在图中，正常不可达

        // 抽象节点走引擎 deleteAbstractNode 递归删除整棵子图树；非抽象走普通 delete_node
        if (node.role === 'knowledge' && deriveNodeForm(node) === 'abstract') {
            const result = deleteAbstractNode({
                graphId: graphView.id,
                nodeId,
                registry: graphStore.graphRegistry,
            })
            if (result.issues.some((issue) => issue.severity === 'error')) {
                // 防御：正常不可达（GRAPH_NOT_FOUND / TARGET_NOT_FOUND / NOT_ABSTRACT）
                console.warn(`[delete] 抽象节点删除被拒绝：${nodeId}`)
                return
            }
            await operations.commitBatches(result.batches, { source: id })
        } else {
            await operations.commitToCurrentGraph(
                [
                    {
                        type: 'delete_node',
                        nodeId,
                    },
                ],
                { source: id },
            )
        }
    }

    async function executeDeleteEdge(edgeId: EdgeId): Promise<void> {
        clearHoverHighlight()

        if (!graphStore.graphView) return

        await operations.commitToCurrentGraph(
            [
                {
                    type: 'delete_edge',
                    edgeId,
                },
            ],
            { source: id },
        )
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
        highlightNodeAtPointer,
        highlightEdgeAtPointer,
        clearHoverHighlight,
        deleteNodeAtPointer,
        deleteEdgeAtPointer,

        // ── 视图消费 ──
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return null
        },
    }
}
