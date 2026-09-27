/**
 * 整树删除编排：删除以某图 id 为根的整棵图谱树（含根）。
 *
 * @remarks
 * 与其他 compose 函数同构——纯函数、不持有状态、只产批次不执行，
 * 调用方拿 `{ batches, issues }` 直接交给 applyBatches 执行。
 *
 * 根图谱树 = 操作日志与 undo/redo 的边界：调用方必须传 `recordLog: false`，
 * 使整树删除不进入操作日志（本函数不构造逆元）。本条为调用方义务。
 *
 * 枚举基准是图级 `parentGraphId`（不是抽象节点的 `childGraphId`、也不用 `ownerNodeId`）——
 * 删除的是「图」这棵树，与抽象节点的子图链在数据损坏时可能不一致，此处以图级链为准。
 */

import type { GraphId, GraphRegistry } from '../../types/graph_data'
import type { AtomicOperationInGraph } from '../../types/atomic_operations'
import type { ComposeIssue, OperationBatch } from '../../types/compose_types'

import { buildEmptyGraphSkeleton } from './delete_abstract_node'

// ═══════════ 参数类型 ═══════════

/**
 * 整树删除操作的输入参数。
 */
export interface DeleteGraphTreeParams {
    /** 待删除树的根图 ID。 */
    rootGraphId: GraphId

    /** 多图注册表（GraphId → GraphData）。 */
    registry: GraphRegistry
}

// ═══════════ deleteGraphTree ═══════════

/**
 * 删除根图及其整棵图谱树，产出后序 DFS 的清空/注销批序列。
 *
 * @remarks
 * 递归后序 DFS（自底向上）：子图先清空注销，本图清空批再紧随其图级注销批。
 * 每个非空图恰好一个清空批（delete_node 覆盖全部节点），空图跳过清空批。
 * 边 / 引用 / 折叠状态由 executeDeleteNode 级联清理，本函数不构造 delete_edge。
 *
 * @param params - 根图 ID 与多图注册表
 * @returns 批序列 + 问题列表；根图不存在时 batches 为空
 */
export function deleteGraphTree(params: DeleteGraphTreeParams): {
    batches: OperationBatch[]
    issues: ComposeIssue[]
} {
    const { rootGraphId, registry } = params
    const issues: ComposeIssue[] = []

    if (!registry.has(rootGraphId)) {
        issues.push({
            severity: 'error',
            code: 'DELETE_GRAPH_TREE_TARGET_NOT_FOUND',
            message: `图 ${rootGraphId} 不在注册表中，无法删除整树。`,
        })
        return { batches: [], issues }
    }

    const batches: OperationBatch[] = []
    collectGraphSubtree(rootGraphId, registry, batches, new Set<GraphId>())

    return { batches, issues }
}

// ═══════════ 内部 ═══════════

/** 后序 DFS 清空并注销 graphId 的子树，批序累积进 batches。 */
function collectGraphSubtree(
    graphId: GraphId,
    registry: GraphRegistry,
    batches: OperationBatch[],
    visited: Set<GraphId>,
): void {
    // 循环终止保障：parentGraphId 成环时不再下探（数据损坏的报告归注册表不变量）
    if (visited.has(graphId)) return
    visited.add(graphId)

    const graph = registry.get(graphId)
    if (!graph) return

    // 子树优先：以图级 parentGraphId 收集子图，本图清空批在其全部子树注销后构造
    for (const [childId, child] of registry) {
        if (child.parentGraphId === graphId) {
            collectGraphSubtree(childId, registry, batches, visited)
        }
    }

    // 清空批：同图全部节点同批删除；空图跳过（delete_graph 只接受空图）
    if (graph.nodes.length > 0) {
        const deleteOps: AtomicOperationInGraph[] = graph.nodes.map((n) => ({
            type: 'delete_node',
            nodeId: n.id,
        }))
        batches.push({
            kind: 'inGraph',
            graph,
            operations: deleteOps,
        })
    }

    // 注销批：清空批之后（delete_graph 只接受空图）
    batches.push({
        kind: 'graphLevel',
        operations: [{ type: 'delete_graph', graph: buildEmptyGraphSkeleton(graph) }],
    })
}
