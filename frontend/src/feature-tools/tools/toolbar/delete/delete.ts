/**
 * 删除工具：悬停高亮目标，单击即删除。
 *
 * @remarks
 * 1. 指针悬停节点或边时立刻施加红色高亮；移出元素或悬停空白时清除。
 * 2. 单击命中的节点或边即执行删除，无需二次确认。
 * 3. 按 deriveNodeForm 分发：抽象节点走 deleteAbstractNode 递归删除整棵子图树，非抽象节点走普通 delete_node。
 * 4. 目标高亮由本工具经 renderer.setOwnerClasses 推送（owner `delete` / class `delete-target`）。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useRenderer } from '@/cytoscape/useRenderer'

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
    const { setOwnerClasses } = useRenderer()
    const id: ToolId = 'delete'

    const isActive = ref(false)

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-pointer' : null
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        clearHoverHighlight()
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function highlightNodeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return
        setOwnerClasses('delete', [hit.id], 'delete-target')
    }

    function highlightEdgeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'edge') return
        setOwnerClasses('delete', [hit.id], 'delete-target')
    }

    function clearHoverHighlight(): void {
        setOwnerClasses('delete', [], 'delete-target')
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

        if (!graphStore.graphView) return

        const node = graphStore.graphView.nodes.find((n) => n.id === nodeId)
        if (!node) return // 防御：节点已不在图中，正常不可达

        // 抽象节点走引擎 deleteAbstractNode 递归删除整棵子图树；非抽象走普通 delete_node
        if (node.role === 'knowledge' && deriveNodeForm(node) === 'abstract') {
            const result = deleteAbstractNode({
                nodeId,
                registry: graphStore.graphRegistry,
            })
            if (result.issues.some((issue) => issue.severity === 'error')) {
                // 防御：正常不可达（TARGET_NOT_FOUND / NOT_ABSTRACT）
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
