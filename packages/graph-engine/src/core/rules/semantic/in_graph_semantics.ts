/**
 * 图内语义规则：按节点字段与图内依赖拓扑判定偏离 L1 强语义的违规。
 *
 * @remarks
 * 属语义族——违反后软件不崩、数据仍可渲染可持久化，故不驻必经校验入口；引擎只提供
 * 可复用纯函数，由调用方按需调用，义务在调用方（判据三段式见 invariants/check_invariants.ts）。
 */

import type { GraphData, NodeData, NodeId, NodePosition } from '../../../types/graph_data'
import type { NodeRadiusMap } from '../../../types/infrastructure_types'
import type { ValidationIssue } from '../../../types/validation'

import { collectDependencyNodeIds } from '../../utils/traversal'
import { hasCollisionAt } from '../../../infrastructure/collision'

/**
 * 节点空标签：label trim 后为空即违规（纯空白也算空）。
 *
 * @param nodeId - 目标节点 id
 * @param label - 待判定标签原文（函数内部 trim）
 * @returns 为空时一条 EMPTY_LABEL error issue；否则空数组
 */
export function validateEmptyLabel(nodeId: NodeId, label: string): ValidationIssue[] {
    if (label.trim() === '') {
        return [
            {
                severity: 'error',
                code: 'EMPTY_LABEL',
                message: '节点标签不能为空。',
                targetType: 'node',
                targetId: nodeId,
            },
        ]
    }

    return []
}

/**
 * 节点位置碰撞：目标位置与图中已有节点重叠即违规。
 *
 * @remarks
 * 只判「新位置 vs 已有节点」；草稿之间的互碰由 infrastructure 的 hasCollisionInDrafts 覆盖。
 *
 * @param nodeId - 待判定节点 id（自身排除在检测外）
 * @param position - 待判定的目标位置
 * @param allNodes - 当前图全部节点（含目标节点自身时按 id 排除）
 * @param nodeRadiusOverrides - 半径覆盖表；缺省按空表处理，缺失项由公式计算
 * @returns 碰撞时一条 NODE_COLLISION error issue；否则空数组
 */
export function validateNodeCollision(
    nodeId: NodeId,
    position: NodePosition,
    allNodes: NodeData[],
    nodeRadiusOverrides?: NodeRadiusMap,
): ValidationIssue[] {
    if (hasCollisionAt(nodeId, position, allNodes, nodeRadiusOverrides ?? new Map())) {
        return [
            {
                severity: 'error',
                code: 'NODE_COLLISION',
                message: '节点位置与已有节点碰撞，无法放置。',
                targetType: 'node',
                targetId: nodeId,
            },
        ]
    }

    return []
}

/**
 * 依赖折叠域：目标节点的可折叠依赖域是否满足折叠前提。
 *
 * @remarks
 * 一条规则域、两条 code，共用同一次依赖域计算：
 * 1. 依赖域为空 → NO_DEPENDENCY_TO_COLLAPSE；
 * 2. 依赖域内含无向边 → DEPENDENCY_REGION_HAS_UNDIRECTED_EDGE。
 * 两个判定顺序固定（先空、后无向边），且相互独立（第一条为真不抑制第二条）。
 *
 * @param graph - 待判定图
 * @param targetNodeId - 折叠目标节点 id
 * @returns 命中的 error issues（两项皆不满足时为空数组）
 */
export function validateCollapseDependency(graph: GraphData, targetNodeId: NodeId): ValidationIssue[] {
    const issues: ValidationIssue[] = []
    const dependencyNodeIds = collectDependencyNodeIds(graph, targetNodeId)

    if (dependencyNodeIds.length === 0) {
        issues.push({
            severity: 'error',
            code: 'NO_DEPENDENCY_TO_COLLAPSE',
            message: '目标节点没有可折叠的有向实边前置依赖。',
            targetType: 'node',
            targetId: targetNodeId,
        })
    }

    if (hasUndirectedEdgeInsideNodeSet(graph, [...dependencyNodeIds, targetNodeId])) {
        issues.push({
            severity: 'error',
            code: 'DEPENDENCY_REGION_HAS_UNDIRECTED_EDGE',
            message: '依赖折叠区域内存在无向边，暂不允许折叠。',
            targetType: 'node',
            targetId: targetNodeId,
        })
    }

    return issues
}

/** 判定依赖域内是否存在两端都在域内的无向边。 */
function hasUndirectedEdgeInsideNodeSet(graph: GraphData, nodeIds: NodeId[]): boolean {
    const nodeIdSet = new Set(nodeIds)

    return graph.edges.some(
        (edge) => edge.direction === 'undirected' && nodeIdSet.has(edge.source) && nodeIdSet.has(edge.target),
    )
}
