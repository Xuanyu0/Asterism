/**
 * 删除工具：支持节点和边的两步确认删除流程。
 *
 * @remarks
 * 1. 首次点击标记待定目标，第二次点击同一目标确认删除；点击不同目标时切换待定目标。
 * 2. notification 暴露删除确认信息供视图渲染。
 * 3. 按 deriveNodeForm 分发：抽象节点 → deleteAbstractNode 递归删除整棵子图树；非抽象节点 → 普通 delete_node。
 * 4. 待定目标的红色高亮由本工具经 renderer.setOwnerClasses 推送（owner `delete` / class `delete-target`）。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useRenderer } from '@/cytoscape/useRenderer'
import { onPointer } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import { deleteAbstractNode, deriveNodeForm } from '@my-project/graph-engine'

import type { NodeId, EdgeId } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import type { ToolBindings, ToolId, Tool, ToolNotification } from '../../types'
import { TOP_TOOL } from '../../types'

export function useDeleteTool(): Tool {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { setOwnerClasses } = useRenderer()
    const inputState = useInputState()
    const id: ToolId = 'delete'

    const isActive = ref(false)
    const pendingDeleteNodeId = ref<NodeId | null>(null)
    const pendingDeleteEdgeId = ref<EdgeId | null>(null)

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-pointer' : null
    })

    const notification = computed<ToolNotification | null>(() => {
        if (!isActive.value) return null
        if (pendingDeleteNodeId.value === null && pendingDeleteEdgeId.value === null) {
            return null
        }

        const nodeId = pendingDeleteNodeId.value
        let targetLabel = '此边'
        let deletesSubtree = false
        if (nodeId !== null) {
            const node = graphStore.graphView?.nodes.find((n) => n.id === nodeId)
            targetLabel = node?.label ?? '此节点'
            // 抽象节点（childGraphId 非空）：确认删除将连带子图树
            deletesSubtree = node?.role === 'knowledge' && deriveNodeForm(node) === 'abstract'
        }

        return {
            visible: true,
            message: deletesSubtree
                ? `再次点击将删除："${targetLabel}"（及其子图）`
                : `再次点击将删除："${targetLabel}"`,
            onCancel: clearPending,
        }
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        clearPending()
        isActive.value = false
    }

    // ── 交互语义 ──

    /** 当前指针命中的元素 id；点击绑定据此定位待定目标。 */
    function currentTargetId(): string | null {
        return inputState.pointerState().targetId ?? null
    }

    async function selectNode(nodeId: NodeId): Promise<void> {
        const current = pendingDeleteNodeId.value

        if (current === nodeId) {
            // 再次点击同一节点 = 确认删除
            await executeDeleteNode(nodeId)
            clearPending()
            return
        }

        pendingDeleteNodeId.value = nodeId
        pendingDeleteEdgeId.value = null
        pushTargetClasses()
    }

    async function selectEdge(edgeId: EdgeId): Promise<void> {
        const current = pendingDeleteEdgeId.value

        if (current === edgeId) {
            // 再次点击同一边 = 确认删除
            await executeDeleteEdge(edgeId)
            clearPending()
            return
        }

        pendingDeleteEdgeId.value = edgeId
        pendingDeleteNodeId.value = null
        pushTargetClasses()
    }

    // ── 内部辅助 ──

    function clearPending(): void {
        pendingDeleteNodeId.value = null
        pendingDeleteEdgeId.value = null
        pushTargetClasses()
    }

    /** 把待定目标（节点或边，至多一个）推送到渲染层的元素 class 表；无待定目标时推空数组即清除。 */
    function pushTargetClasses(): void {
        const ids: string[] = []
        if (pendingDeleteNodeId.value !== null) ids.push(pendingDeleteNodeId.value)
        if (pendingDeleteEdgeId.value !== null) ids.push(pendingDeleteEdgeId.value)
        setOwnerClasses('delete', ids, 'delete-target')
    }

    async function executeDeleteNode(nodeId: NodeId): Promise<void> {
        if (!graphStore.graphView) return

        const node = graphStore.graphView.nodes.find((n) => n.id === nodeId)
        if (!node) return // 防御：节点不存在（两击确认保证在图中，正常不可达）

        // 抽象节点 → 递归删除整棵子图树（07.3 compose）；非抽象 → 普通 delete_node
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

    // ── 绑定 ──

    const bindings: ToolBindings = new Map<string, readonly Binding[]>([
        [
            TOP_TOOL,
            [
                onPointer('left', 'click', {
                    hit: 'node',
                    run: () => {
                        const nid = currentTargetId()
                        if (nid !== null) return selectNode(nid)
                    },
                }),
                onPointer('left', 'click', {
                    hit: 'edge',
                    run: () => {
                        const eid = currentTargetId()
                        if (eid !== null) return selectEdge(eid)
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
