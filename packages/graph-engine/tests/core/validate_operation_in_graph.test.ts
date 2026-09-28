/**
 * 核心层图内操作校验路径测试。覆盖 9 种图内操作的合法/非法路径。
 */

import type { GraphData, NodeId, GraphId } from '../../src/types/graph_data'
import { validateOperationInGraph } from '../../src/core/rules/preconditions/in_graph'
import { validateEmptyLabel, validateCollapseDependency } from '../../src/core/rules/semantic/in_graph_semantics'
import { createNode, createEdge, assembleGraph } from '../test_case_factory'

const G = 'test-v' as GraphId

function makeGraph(nodes = 2, edges = 0): GraphData {
    const n: GraphData['nodes'] = []
    for (let i = 0; i < nodes; i++) {
        n.push(createNode({ id: `n${i}` as NodeId, graphId: G }))
    }
    const e: GraphData['edges'] = []
    for (let i = 0; i < edges; i++) {
        e.push(
            createEdge({
                id: `e${i}` as NodeId,
                graphId: G,
                source: `n${i}` as NodeId,
                target: `n${i + 1}` as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        )
    }
    return assembleGraph({ id: G, nodes: n, edges: e })
}

// ═══════════ add_node ═══════════

describe('validate add_node', () => {
    test('合法 add_node', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'add_node',
            node: createNode({ id: 'n-new' as NodeId, graphId: G }),
        })
        expect(result.valid).toBe(true)
    })

    test('ID 重复不在 Phase 1 拒绝（升为 Phase 3 不变量）', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'add_node',
            node: createNode({ id: 'n0' as NodeId, graphId: G }),
        })
        expect(result.valid).toBe(true)
    })

    test('label 为空字符串 → 语义规则 validateEmptyLabel 产 EMPTY_LABEL', () => {
        const issues = validateEmptyLabel('n-empty' as NodeId, '')
        expect(issues).toHaveLength(1)
        expect(issues[0]?.code).toBe('EMPTY_LABEL')
        expect(issues[0]?.message).toBe('节点标签不能为空。')
        expect(issues[0]?.targetType).toBe('node')
        expect(issues[0]?.targetId).toBe('n-empty')
    })

    test('label 为纯空白 → EMPTY_LABEL（trim 语义）', () => {
        expect(validateEmptyLabel('n-blank' as NodeId, '   ')).toHaveLength(1)
    })

    test('正常 label → 无 EMPTY_LABEL', () => {
        expect(validateEmptyLabel('n-ok' as NodeId, '知识节点')).toHaveLength(0)
    })

    test('空 label 不再是 Phase 1 前提（语义族撤出必经入口）', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'add_node',
            node: createNode({ id: 'n-empty' as NodeId, graphId: G, label: '' }),
        })
        expect(result.valid).toBe(true)
    })
})

// ═══════════ add_edge ═══════════

describe('validate add_edge', () => {
    test('合法 add_edge（有向实边）', () => {
        const graph = makeGraph(3)
        const result = validateOperationInGraph(graph, {
            type: 'add_edge',
            edge: createEdge({
                id: 'e-new' as NodeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n1' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        })
        expect(result.valid).toBe(true)
    })

    test('端点悬空由 Phase 3 悬空边规则检出（validateOperation 只校验前提）', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'add_edge',
            edge: createEdge({
                id: 'e-new' as NodeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n-x' as NodeId,
                kind: 'real',
                direction: 'undirected',
            }),
        })
        // validateOperation 不再检查端点存在性——EDGE_SOURCE/TARGET_NOT_FOUND 悬空边规则
        // 在 applyBatch Phase 3（structural.ts）统一执行，dry-run 后整批丢弃
        expect(result.valid).toBe(true)
    })

    test('自环由 applyBatch 全局规则检出（validateOperation 只校验前提）', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'add_edge',
            edge: createEdge({
                id: 'e-self' as NodeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n0' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        })
        // validateOperation 不再检查自环——全局规则在 applyBatch Phase 3 统一执行
        expect(result.valid).toBe(true)
    })

    test('重边由 applyBatch 全局规则检出（validateOperation 只校验前提）', () => {
        const graph = makeGraph(3, 1) // e0 已连接 n0→n1
        const result = validateOperationInGraph(graph, {
            type: 'add_edge',
            edge: createEdge({
                id: 'e-dup' as NodeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n1' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        })
        // validateOperation 不再检查重边——全局规则在 applyBatch Phase 3 统一执行
        expect(result.valid).toBe(true)
    })
})

// ═══════════ delete_node ═══════════

describe('validate delete_node', () => {
    test('合法 delete_node', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'delete_node',
            nodeId: 'n0' as NodeId,
        })
        expect(result.valid).toBe(true)
    })

    test('节点不存在', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'delete_node',
            nodeId: 'n-x' as NodeId,
        })
        expect(result.valid).toBe(false)
        expect(result.issues.some((i) => i.code === 'NODE_NOT_FOUND')).toBe(true)
    })
})

// ═══════════ delete_edge ═══════════

describe('validate delete_edge', () => {
    test('合法 delete_edge', () => {
        const graph = makeGraph(2, 1)
        const result = validateOperationInGraph(graph, {
            type: 'delete_edge',
            edgeId: 'e0' as NodeId,
        })
        expect(result.valid).toBe(true)
    })

    test('边不存在', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'delete_edge',
            edgeId: 'e-x' as NodeId,
        })
        expect(result.valid).toBe(false)
    })
})

// ═══════════ update_node ═══════════

describe('validate update_node', () => {
    test('合法 update_node', () => {
        // makeGraph uses assembleGraph which runs normalize+validate.
        // Construct a minimal valid node manually to avoid validateGraph overhead.
        const g: GraphData = {
            id: G,
            kind: 'root',
            title: 't',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        const n0 = createNode({ id: 'n0' as NodeId, graphId: G, label: 'src' })
        const graph = { ...g, nodes: [n0] }
        const result = validateOperationInGraph(graph, {
            type: 'update_node',
            node: { ...n0, label: 'updated' },
        })
        expect(result.valid).toBe(true)
    })

    test('节点不存在', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'update_node',
            node: createNode({ id: 'n-x' as NodeId, graphId: G }),
        })
        expect(result.valid).toBe(false)
    })
})

// ═══════════ update_edge ═══════════

describe('validate update_edge', () => {
    test('合法 update_edge', () => {
        const graph = makeGraph(2, 1)
        const result = validateOperationInGraph(graph, {
            type: 'update_edge',
            edge: { ...graph.edges[0]!, label: 'new-label' },
        })
        expect(result.valid).toBe(true)
    })

    test('边不存在', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'update_edge',
            edge: createEdge({
                id: 'e-x' as NodeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n1' as NodeId,
                kind: 'real',
                direction: 'undirected',
            }),
        })
        expect(result.valid).toBe(false)
    })
})

// ═══════════ move_node ═══════════

describe('validate move_node', () => {
    test('合法 move_node', () => {
        const graph = makeGraph(2)
        const result = validateOperationInGraph(graph, {
            type: 'move_node',
            nodeId: 'n0' as NodeId,
            position: { x: 100, y: 200 },
        })
        expect(result.valid).toBe(true)
    })
})

// ═══════════ collapse_dependency / expand_dependency ═══════════

describe('validate collapse/expand', () => {
    test('合法 collapse_dependency', () => {
        const graph = makeGraph(3, 2) // e0: n0→n1, e1: n1→n2
        const result = validateOperationInGraph(graph, {
            type: 'collapse_dependency',
            targetNodeId: 'n2' as NodeId,
        })
        expect(result.valid).toBe(true)
    })

    test('合法 expand_dependency', () => {
        const graph = makeGraph(3, 2)
        const result = validateOperationInGraph(graph, {
            type: 'expand_dependency',
            targetNodeId: 'n0' as NodeId,
        })
        expect(result.valid).toBe(true)
    })

    test('依赖域为空：Phase 1 不拦，语义规则产 NO_DEPENDENCY_TO_COLLAPSE', () => {
        // n2 无任何前置依赖（依赖边已被删）
        const graph = makeGraph(3)
        const result = validateOperationInGraph(graph, {
            type: 'collapse_dependency',
            targetNodeId: 'n2' as NodeId,
        })
        expect(result.valid).toBe(true)
        expect(validateCollapseDependency(graph, 'n2' as NodeId).map((issue) => issue.code)).toContain(
            'NO_DEPENDENCY_TO_COLLAPSE',
        )
    })

    test('依赖域含无向边：语义规则产 DEPENDENCY_REGION_HAS_UNDIRECTED_EDGE', () => {
        const graph = makeGraph(3, 2) // n0→n1→n2，n2 的依赖域 = {n1, n0}
        graph.edges.push(
            createEdge({
                id: 'e-undir' as NodeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n2' as NodeId,
                kind: 'real',
                direction: 'undirected',
            }),
        )
        expect(validateCollapseDependency(graph, 'n2' as NodeId).map((issue) => issue.code)).toContain(
            'DEPENDENCY_REGION_HAS_UNDIRECTED_EDGE',
        )
    })

    test('带 foldedNodeIds 时目标节点存在性检查仍生效', () => {
        const graph = makeGraph(3)
        const result = validateOperationInGraph(graph, {
            type: 'collapse_dependency',
            targetNodeId: 'n-missing' as NodeId,
            foldedNodeIds: ['n0' as NodeId],
        })
        expect(result.valid).toBe(false)
        expect(result.issues.map((issue) => issue.code)).toContain('NODE_NOT_FOUND')
    })
})
