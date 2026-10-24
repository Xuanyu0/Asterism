import { computed, shallowRef } from 'vue'

import { useGraphStore } from '@/graph/graph_store'

import type { EdgeId, NodeId } from '@my-project/graph-engine'

/**
 * 选中集：只读状态 + 变更入口。
 *
 * @remarks
 * 四个状态成员全部是 getter，读取发生在响应式上下文中即建立依赖追踪；
 * 对象身份终生稳定——单次调用返回的那个对象自始至终是同一个。
 *
 * 不变量：
 * 1. 选中边的两个端点都不在选中节点集内（节点优先级归一）。
 * 2. 归一不回溯——取消端点选中后，先前被归一移除的边不自动恢复。
 * 3. 变更以整体替换写回存储，不做原地修改。
 */
export interface SelectionAPI {
    /** 当前选中的节点 ID 集合 */
    readonly nodeIds: ReadonlySet<NodeId>
    /** 当前选中的边 ID 集合 */
    readonly edgeIds: ReadonlySet<EdgeId>
    /** 节点在前、边在后 */
    readonly elementIds: readonly (NodeId | EdgeId)[]
    /** 节点与边均为空时为 true */
    readonly isEmpty: boolean

    /** 翻转该节点的选中状态: 选中变未选中, 未选中变选中 */
    toggleNode(nodeId: NodeId): void
    /** 翻转该边的选中状态; 若其端点随后被选中, 会被归一移除 */
    toggleEdge(edgeId: EdgeId): void
    /**
     * 把框选命中的节点应用到选中集。
     *
     * @param nodeIds - 框选命中的节点; 重复 ID 只计一次
     * @param mode - 传 `flip` 对框内已选中者取消、未选中者选入; 传 `union` 只并入不取消
     */
    applyBox(nodeIds: NodeId[], mode: 'flip' | 'union'): void

    /**
     * 按项目约定应用框选结果：`altKey` 为真时只加不减（union），否则翻转（flip）。
     *
     * @param nodeIds - 框选命中的节点
     * @param modifiers - 手势携带的修饰键
     */
    applyBoxByModifiers(nodeIds: NodeId[], modifiers: { altKey: boolean }): void
    /** 清空整个选中集 */
    clear(): void
}

/**
 * 创建一个独立的选中集。
 *
 * @remarks
 * 工厂而非单例：每个工具各持一份，切换工具即自然隔离；清空由各 handler 在自己的生命周期里完成。
 * 选中集不是 GraphData：不持久化、不进 undo / redo、不写 `graph_store`；只读当前视图的边端点用于归一。
 *
 * @returns 只读状态与变更入口
 */
export function createSelection(): SelectionAPI {
    const graphStore = useGraphStore()

    const selectedNodeIds = shallowRef<ReadonlySet<NodeId>>(new Set<NodeId>())
    const selectedEdgeIds = shallowRef<ReadonlySet<EdgeId>>(new Set<EdgeId>())

    const selectedElementIds = computed<readonly (NodeId | EdgeId)[]>(() => [
        ...selectedNodeIds.value,
        ...selectedEdgeIds.value,
    ])

    function toggleNode(nodeId: NodeId): void {
        applyChange(toggleIn(selectedNodeIds.value, nodeId), selectedEdgeIds.value)
    }

    function toggleEdge(edgeId: EdgeId): void {
        applyChange(selectedNodeIds.value, toggleIn(selectedEdgeIds.value, edgeId))
    }

    function applyBox(nodeIds: NodeId[], mode: 'flip' | 'union'): void {
        const next = new Set(selectedNodeIds.value)
        for (const nodeId of new Set(nodeIds)) {
            if (mode === 'flip' && next.has(nodeId)) {
                next.delete(nodeId)
            } else {
                next.add(nodeId)
            }
        }
        applyChange(next, selectedEdgeIds.value)
    }

    function applyBoxByModifiers(nodeIds: NodeId[], modifiers: { altKey: boolean }): void {
        applyBox(nodeIds, modifiers.altKey ? 'union' : 'flip')
    }

    function clear(): void {
        selectedNodeIds.value = new Set<NodeId>()
        selectedEdgeIds.value = new Set<EdgeId>()
    }

    /**
     * 应用更改并剔除一些依附于当前已被选中的节点的边
     *
     * @param nextNodeIds - 当前提交选中的节点
     * @param nextEdgeIds - 当前提交选中的边
     */
    function applyChange(nextNodeIds: ReadonlySet<NodeId>, nextEdgeIds: ReadonlySet<EdgeId>): void {
        selectedNodeIds.value = nextNodeIds
        selectedEdgeIds.value = dropEdgesTouchingSelectedNodes(nextEdgeIds, nextNodeIds)
    }

    /**
     * 移除端点已被选中的边：同一选中意图由节点代表，边不再重复表达。
     *
     * @remarks
     * 端点查不到（边不在当前图）时不视为被节点代表，保留该边。
     */
    function dropEdgesTouchingSelectedNodes(
        edgeIds: ReadonlySet<EdgeId>,
        nodeIds: ReadonlySet<NodeId>,
    ): ReadonlySet<EdgeId> {
        if (nodeIds.size === 0 || edgeIds.size === 0) return edgeIds

        const edges = graphStore.graphView?.edges ?? []
        let next: Set<EdgeId> | null = null

        for (const edgeId of edgeIds) {
            const edge = edges.find((candidate) => candidate.id === edgeId)
            if (!edge) continue
            if (!nodeIds.has(edge.source) && !nodeIds.has(edge.target)) continue
            next ??= new Set(edgeIds)
            next.delete(edgeId)
        }

        return next ?? edgeIds
    }

    return {
        get nodeIds() {
            return selectedNodeIds.value
        },
        get edgeIds() {
            return selectedEdgeIds.value
        },
        get elementIds() {
            return selectedElementIds.value
        },
        get isEmpty() {
            return selectedNodeIds.value.size === 0 && selectedEdgeIds.value.size === 0
        },
        toggleNode,
        toggleEdge,
        applyBox,
        applyBoxByModifiers,
        clear,
    }
}

/** 返回把 item 翻转后的新集合, 不修改入参 */
function toggleIn<T>(set: ReadonlySet<T>, item: T): Set<T> {
    const next = new Set(set)
    if (next.has(item)) {
        next.delete(item)
    } else {
        next.add(item)
    }
    return next
}
