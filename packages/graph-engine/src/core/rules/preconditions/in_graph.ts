/**
 * 图内前置条件校验：校验单步图内原子操作的前提条件。
 *
 * @remarks
 * 只校验操作前提（节点存在、位置有效等）；GraphData 不变量
 * （自环、重边、悬空边、元素 id 唯一等）由 applyBatch Phase 3 统一校验——
 * 规则声明与执行见 core/rules/invariants/。语义规则（空 label、位置碰撞、折叠依赖域）
 * 已撤出必经入口，见 core/rules/semantic/。
 * 图级操作（add_graph / delete_graph / update_graph）不在此校验——由同目录
 * graph_level.ts 在多图上下文校验。
 */

import type { GraphData, NodeData, EdgeData, NodeId } from '../../../types/graph_data'
import type { AtomicOperationInGraph } from '../../../types/atomic_operations'
import type { ValidationIssue, ValidationResult } from '../../../types/validation'

import { toValidationResult } from '../../utils/validation_result'

/**
 * 校验单步图内原子操作的前提条件。
 *
 * @remarks
 * 只校验局部前提条件；GraphData 不变量由 applyBatch Phase 3 统一校验。
 * 由 applyBatch 内部 Phase 1 调用。
 *
 * @param graph - 操作前的图
 * @param operation - 待校验的图内原子操作
 * @returns 校验结果（valid + issues）。
 */
export function validateOperationInGraph(graph: GraphData, operation: AtomicOperationInGraph): ValidationResult {
    switch (operation.type) {
        case 'add_node':
            return validateAddNode(graph, operation)

        case 'add_edge':
            return validateAddEdge(graph, operation)

        case 'delete_node':
            return validateDeleteNode(graph, operation)

        case 'delete_edge':
            return validateDeleteEdge(graph, operation)

        case 'update_node':
            return validateUpdateNode(graph, operation)

        case 'update_edge':
            return validateUpdateEdge(graph, operation)

        case 'move_node':
            return validateMoveNode(graph, operation)

        case 'collapse_dependency':
            return validateCollapseDependency(graph, operation)

        case 'expand_dependency':
            return validateExpandDependency(graph, operation)
    }
}

// ═══════════ 工具函数 ═══════════

function hasNode(graph: GraphData, nodeId: NodeId): boolean {
    return graph.nodes.some((node) => node.id === nodeId)
}

// ═══════════ 操作校验 ═══════════

function validateAddNode(graph: GraphData, operation: { type: 'add_node'; node: NodeData }): ValidationResult {
    // 无前置条件
    // 元素 id 唯一已升为 Phase 3 不变量；空 label / 位置碰撞属语义族
    return toValidationResult([])
}

function validateAddEdge(graph: GraphData, operation: { type: 'add_edge'; edge: EdgeData }): ValidationResult {
    // 端点存在性已迁至 Phase 3 硬性不变量（structural.ts EDGE_*_NOT_FOUND 悬空边规则）
    // 刻意留空提醒该操作没有前置条件
    return toValidationResult([])
}

function validateDeleteNode(graph: GraphData, operation: { type: 'delete_node'; nodeId: NodeId }): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!hasNode(graph, operation.nodeId)) {
        issues.push({
            severity: 'error',
            code: 'NODE_NOT_FOUND',
            message: '不能删除不存在的节点。',
            targetType: 'node',
            targetId: operation.nodeId,
        })
    }

    return toValidationResult(issues)
}

function validateDeleteEdge(graph: GraphData, operation: { type: 'delete_edge'; edgeId: string }): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!graph.edges.some((edge) => edge.id === operation.edgeId)) {
        issues.push({
            severity: 'error',
            code: 'EDGE_NOT_FOUND',
            message: '不能删除不存在的边。',
            targetType: 'edge',
            targetId: operation.edgeId,
        })
    }

    return toValidationResult(issues)
}

function validateUpdateNode(graph: GraphData, operation: { type: 'update_node'; node: NodeData }): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!hasNode(graph, operation.node.id)) {
        issues.push({
            severity: 'error',
            code: 'NODE_NOT_FOUND',
            message: '不能更新不存在的节点。',
            targetType: 'node',
            targetId: operation.node.id,
        })
    }

    return toValidationResult(issues)
}

function validateUpdateEdge(graph: GraphData, operation: { type: 'update_edge'; edge: EdgeData }): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!graph.edges.some((edge) => edge.id === operation.edge.id)) {
        issues.push({
            severity: 'error',
            code: 'EDGE_NOT_FOUND',
            message: '不能更新不存在的边。',
            targetType: 'edge',
            targetId: operation.edge.id,
        })
    }

    // 端点存在性已迁至 Phase 3 硬性不变量（structural.ts EDGE_*_NOT_FOUND 悬空边规则）

    return toValidationResult(issues)
}

function validateMoveNode(
    graph: GraphData,
    operation: {
        type: 'move_node'
        nodeId: NodeId
        position: { x: number; y: number }
    },
): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!hasNode(graph, operation.nodeId)) {
        issues.push({
            severity: 'error',
            code: 'NODE_NOT_FOUND',
            message: '不能移动不存在的节点。',
            targetType: 'node',
            targetId: operation.nodeId,
        })
    }

    if (!Number.isFinite(operation.position.x) || !Number.isFinite(operation.position.y)) {
        issues.push({
            severity: 'error',
            code: 'INVALID_NODE_POSITION',
            message: '节点位置必须是有效数字。',
            targetType: 'node',
            targetId: operation.nodeId,
        })
    }

    return toValidationResult(issues)
}

function validateCollapseDependency(
    graph: GraphData,
    operation: {
        type: 'collapse_dependency'
        targetNodeId: NodeId
    },
): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!hasNode(graph, operation.targetNodeId)) {
        issues.push({
            severity: 'error',
            code: 'NODE_NOT_FOUND',
            message: '不能折叠不存在的目标节点。',
            targetType: 'node',
            targetId: operation.targetNodeId,
        })
    }

    return toValidationResult(issues)
}

function validateExpandDependency(
    graph: GraphData,
    operation: { type: 'expand_dependency'; targetNodeId: NodeId },
): ValidationResult {
    const issues: ValidationIssue[] = []

    if (!hasNode(graph, operation.targetNodeId)) {
        issues.push({
            severity: 'error',
            code: 'NODE_NOT_FOUND',
            message: '不能展开不存在的目标节点。',
            targetType: 'node',
            targetId: operation.targetNodeId,
        })
    }

    return toValidationResult(issues)
}
