/**
 * 结构语义规则：按结果图形态判定偏离 L1 强语义的违规。
 *
 * @remarks
 * 属语义族——违反后软件不崩、数据仍可渲染可持久化，故不驻必经校验入口；引擎只提供
 * 可复用纯函数，由调用方按需调用，义务在调用方（判据三段式见 invariants/check_invariants.ts）。
 * 三条规则均以 `(graph) => ValidationIssue[]` 直出，不产 operations、不做前置判断。
 */

import type { GraphData } from '../../../types/graph_data'
import type { ValidationIssue } from '../../../types/validation'

import { indexNodesById } from '../../utils/graph_index'

/**
 * 有向实边环：仅由 real + directed 边构成的环违规（L1 要求中继节点处可绕过的强语义）。
 *
 * @remarks
 * 无向边、虚边不参与环判定——有向虚边参与的环是合法的。
 *
 * @param graph - 待校验的 GraphData
 * @returns 存在环时一条 REAL_DIRECTED_CYCLE_FORBIDDEN error issue；否则空数组
 */
export function validateRealDirectedCycle(graph: GraphData): ValidationIssue[] {
    const adjacency = new Map<string, string[]>()

    for (const node of graph.nodes) {
        adjacency.set(node.id, [])
    }

    for (const edge of graph.edges) {
        if (edge.kind === 'real' && edge.direction === 'directed') {
            adjacency.get(edge.source)?.push(edge.target)
        }
    }

    const visited = new Set<string>()
    const visiting = new Set<string>()

    const dfs = (nodeId: string): boolean => {
        if (visiting.has(nodeId)) return true
        if (visited.has(nodeId)) return false

        visiting.add(nodeId)

        for (const next of adjacency.get(nodeId) ?? []) {
            if (dfs(next)) return true
        }

        visiting.delete(nodeId)
        visited.add(nodeId)

        return false
    }

    for (const node of graph.nodes) {
        if (dfs(node.id)) {
            return [
                {
                    severity: 'error',
                    code: 'REAL_DIRECTED_CYCLE_FORBIDDEN',
                    message: '禁止只通过有向实边形成环。',
                    targetType: 'graph',
                    targetId: graph.id,
                },
            ]
        }
    }

    return []
}

/**
 * 虚节点边类型：知识虚节点只能通过无向虚边与其他节点连接。
 *
 * @param graph - 待校验的 GraphData
 * @returns 每条违规边一条 VIRTUAL_NODE_EDGE_TYPE_INVALID error issue；否则空数组
 */
export function validateVirtualNodeEdgeType(graph: GraphData): ValidationIssue[] {
    const issues: ValidationIssue[] = []
    const nodeMap = indexNodesById(graph)

    for (const edge of graph.edges) {
        const sourceNode = nodeMap.get(edge.source)
        const targetNode = nodeMap.get(edge.target)

        if (!sourceNode || !targetNode) continue
        if (sourceNode.role !== 'knowledge' || targetNode.role !== 'knowledge') continue
        if (sourceNode.kind !== 'virtual' && targetNode.kind !== 'virtual') continue

        if (edge.kind !== 'virtual' || edge.direction !== 'undirected') {
            issues.push({
                severity: 'error',
                code: 'VIRTUAL_NODE_EDGE_TYPE_INVALID',
                message: '虚节点只能通过无向虚边与其他节点连接。',
                targetType: 'edge',
                targetId: edge.id,
            })
        }
    }

    return issues
}

/**
 * 启发节点引用：启发引用节点只能通过有向虚边连接。
 *
 * @param graph - 待校验的 GraphData
 * @returns 每条违规边一条 HEURISTIC_NODE_EDGE_TYPE_INVALID error issue；否则空数组
 */
export function validateHeuristicReferences(graph: GraphData): ValidationIssue[] {
    const issues: ValidationIssue[] = []
    const nodeMap = indexNodesById(graph)

    for (const edge of graph.edges) {
        const sourceNode = nodeMap.get(edge.source)
        const targetNode = nodeMap.get(edge.target)

        const sourceIsHeuristic = sourceNode?.role === 'reference' && sourceNode.referenceKind === 'heuristic'
        const targetIsHeuristic = targetNode?.role === 'reference' && targetNode.referenceKind === 'heuristic'

        if (!sourceIsHeuristic && !targetIsHeuristic) continue

        if (edge.kind !== 'virtual' || edge.direction !== 'directed') {
            issues.push({
                severity: 'error',
                code: 'HEURISTIC_NODE_EDGE_TYPE_INVALID',
                message: '启发节点只能通过有向虚边连接。',
                targetType: 'edge',
                targetId: edge.id,
            })
        }
    }

    return issues
}
