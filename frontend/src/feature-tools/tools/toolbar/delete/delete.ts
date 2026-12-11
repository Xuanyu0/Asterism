/**
 * 删除工具：悬停高亮目标，单击即删除。
 *
 * @remarks
 * 1. 指针悬停节点或边时立刻施加红色高亮；移出元素或悬停空白时清除。
 * 2. 单击命中的节点或边即执行删除，无需二次确认。
 * 3. 按 deriveNodeForm 分发：抽象节点走 deleteAbstractNode 递归删除整棵子图树，非抽象节点走普通 delete_node。
 * 4. 目标状态经 setOwnerClasses 声明（owner `delete` / class `delete-target`）；
 *    进出过渡由本工具经 renderer.animateElementStyle 显式声明。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useRenderer } from '@/cytoscape/useRenderer'
import {
    CANVAS_DELETE_OUTLINE_WIDTH,
    CANVAS_EDGE_BASE_COLOR,
    CANVAS_NODE_OUTLINE_OFFSET,
    CANVAS_WARNING_COLOR,
} from '@/cytoscape/cy_style'

import { deleteAbstractNode, deriveNodeForm } from '@my-project/graph-engine'

import type { EventRuntimeData } from '@/input/types'
import type { NodeId, EdgeId } from '@my-project/graph-engine'

import type { ToolId, ToolHandler } from '../../../types'

/** 删除高亮的过渡参数：节点描边与边色分别声明。 */
export const NODE_HIGHLIGHT_ANIMATION = { durationMs: 90, easing: 'ease-out' as const }
export const EDGE_HIGHLIGHT_ANIMATION = { durationMs: 120, easing: 'ease-out' as const }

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
    const { setOwnerClasses, animateElementStyle } = useRenderer()
    const id: ToolId = 'delete'

    const isActive = ref(false)

    /** 当前高亮目标；null 表示没有。用于离开时声明反向过渡。 */
    let hoveredTarget: { kind: 'node'; id: NodeId } | { kind: 'edge'; id: EdgeId } | null = null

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
        if (hoveredTarget?.kind === 'node' && hoveredTarget.id === hit.id) return

        clearHoverHighlight()
        animateElementStyle(
            new Map([[hit.id, { 'outline-width': CANVAS_DELETE_OUTLINE_WIDTH }]]),
            NODE_HIGHLIGHT_ANIMATION,
        )
        setOwnerClasses('delete', [hit.id], 'delete-target')
        hoveredTarget = { kind: 'node', id: hit.id }
    }

    function highlightEdgeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'edge') return
        if (hoveredTarget?.kind === 'edge' && hoveredTarget.id === hit.id) return

        clearHoverHighlight()
        animateElementStyle(
            new Map([
                [
                    hit.id,
                    {
                        'line-color': CANVAS_WARNING_COLOR,
                        'target-arrow-color': CANVAS_WARNING_COLOR,
                    },
                ],
            ]),
            EDGE_HIGHLIGHT_ANIMATION,
        )
        setOwnerClasses('delete', [hit.id], 'delete-target')
        hoveredTarget = { kind: 'edge', id: hit.id }
    }

    function clearHoverHighlight(): void {
        if (hoveredTarget?.kind === 'node') {
            animateElementStyle(
                new Map([
                    [
                        hoveredTarget.id,
                        {
                            'outline-width': 0,
                            'outline-color': CANVAS_WARNING_COLOR,
                            'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                        },
                    ],
                ]),
                NODE_HIGHLIGHT_ANIMATION,
            )
        } else if (hoveredTarget?.kind === 'edge') {
            animateElementStyle(
                new Map([
                    [
                        hoveredTarget.id,
                        {
                            'line-color': CANVAS_EDGE_BASE_COLOR,
                            'target-arrow-color': CANVAS_EDGE_BASE_COLOR,
                        },
                    ],
                ]),
                EDGE_HIGHLIGHT_ANIMATION,
            )
        }

        hoveredTarget = null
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
