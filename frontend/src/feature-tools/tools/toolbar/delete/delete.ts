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
import { reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { useRenderer } from '@/cytoscape/useRenderer'
import { useInputState } from '@/input/input_state'

import { deleteAbstractNode, deriveNodeForm } from '@my-project/graph-engine'

import type { NodeId, EdgeId } from '@my-project/graph-engine'

import type { ToolId, ToolHandler, ToolNotification } from '../../../types'

/** 删除工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface DeleteToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 节点单击：未标记则标记待删；再次单击同一节点才执行删除。 */
    selectNodeAtPointer(): void | Promise<void>
    /** 边单击：未标记则标记待删；再次单击同一边才执行删除。 */
    selectEdgeAtPointer(): void | Promise<void>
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

    // ── 供绑定表使用 ──

    function selectNodeAtPointer(): void | Promise<void> {
        const nodeId = targetIdAtPointer('node')
        if (nodeId === null) return
        return selectNode(nodeId)
    }

    function selectEdgeAtPointer(): void | Promise<void> {
        const edgeId = targetIdAtPointer('edge')
        if (edgeId === null) return
        return selectEdge(edgeId)
    }

    // ── 交互语义 ──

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
        selectNodeAtPointer,
        selectEdgeAtPointer,

        // ── 视图消费 ──
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
    }
}
