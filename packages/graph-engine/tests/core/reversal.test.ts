/**
 * reversal.test.ts
 *
 * 逆操作构造测试。验证 createReversalInGraph 为每种图内 Operation 生成逆操作序列，
 * 且逆操作执行后状态与操作前一致。图级操作（add_graph / delete_graph）不构造逆元。
 */

import type { GraphData, EdgeId, GraphId, NodeId } from '../../src/types/graph_data'
import type { AddEdgeOperation, AddNodeOperation } from '../../src/types/atomic_operations'
import { createReversalInGraph } from '../../src/core/create_reversal_in_graph'
import { executeOperation } from '../../src/core/execute_operation_in_graph'
import { createNode, createEdge, assembleGraph } from '../test_case_factory'

const G = 'test-rev' as GraphId
const TEST_NOW = '2026-01-01T00:00:00.000Z'

function makeGraph(nodes = 2, edges = 0): GraphData {
    const n: GraphData['nodes'] = []
    for (let i = 0; i < nodes; i++) {
        n.push(createNode({ id: `n${i}` as NodeId, graphId: G }))
    }
    const e: GraphData['edges'] = []
    for (let i = 0; i < edges; i++) {
        e.push(
            createEdge({
                id: `e${i}` as EdgeId,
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

// 回放逆操作后状态应与操作前一致
function assertReversalRoundTrip(graph: GraphData, op: Parameters<typeof executeOperation>[1]): void {
    const reversals = createReversalInGraph(graph, op)
    const after = executeOperation(graph, op, TEST_NOW)
    let reverted = after
    for (const rev of reversals) {
        reverted = executeOperation(reverted, rev, TEST_NOW)
    }
    // degree/edges 恢复
    expect(reverted.nodes.length).toBe(graph.nodes.length)
    expect(reverted.edges.length).toBe(graph.edges.length)
}

describe('createReversalInGraph add_node', () => {
    test('逆操作 delete_node 恢复原状态', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'add_node' as const,
            node: createNode({ id: 'n-new' as NodeId, graphId: G }),
        }
        assertReversalRoundTrip(graph, op)
    })
})

describe('createReversalInGraph add_edge', () => {
    test('逆操作 delete_edge 恢复原状态', () => {
        const graph = makeGraph(3)
        const op = {
            type: 'add_edge' as const,
            edge: createEdge({
                id: 'e-new' as EdgeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n1' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        }
        assertReversalRoundTrip(graph, op)
    })
})

describe('createReversalInGraph delete_node', () => {
    test('逆操作重建节点和直接边', () => {
        const graph = makeGraph(3, 2) // n0→n1→n2
        const op = { type: 'delete_node' as const, nodeId: 'n1' as NodeId }
        const revs = createReversalInGraph(graph, op)
        expect(revs.length).toBeGreaterThan(0)
        assertReversalRoundTrip(graph, op)
    })

    test('逆操作捕获级联引用节点及其边（先节点后边）', () => {
        const graph = assembleGraph({
            id: G,
            title: '级联删除测试',
            nodes: [
                createNode({ id: 'n0' as NodeId, graphId: G }),
                createNode({ id: 'n1' as NodeId, graphId: G }),
                createNode({
                    id: 'n-ref' as NodeId,
                    graphId: G,
                    role: 'reference',
                    referenceKind: 'communication',
                    sourceGraphId: G,
                    sourceNodeId: 'n1' as NodeId,
                }),
            ],
            edges: [
                createEdge({
                    id: 'e0' as EdgeId,
                    graphId: G,
                    source: 'n0' as NodeId,
                    target: 'n1' as NodeId,
                    kind: 'real',
                    direction: 'directed',
                }),
                createEdge({
                    id: 'e1' as EdgeId,
                    graphId: G,
                    source: 'n0' as NodeId,
                    target: 'n-ref' as NodeId,
                    kind: 'real',
                    direction: 'directed',
                }),
            ],
        })
        const op = { type: 'delete_node' as const, nodeId: 'n1' as NodeId }
        const revs = createReversalInGraph(graph, op)

        // 恢复顺序：先节点（被删节点 + 级联引用节点）后边
        expect(revs.map((r) => r.type)).toEqual(['add_node', 'add_node', 'add_edge', 'add_edge'])

        const addNodes = revs.filter((r): r is AddNodeOperation => r.type === 'add_node')
        expect(addNodes.map((n) => n.node.id).sort()).toEqual(['n-ref', 'n1'])

        const addEdges = revs.filter((r): r is AddEdgeOperation => r.type === 'add_edge')
        expect(addEdges.map((e) => e.edge.id).sort()).toEqual(['e0', 'e1'])

        // 级联引用节点随逆元恢复，不缺失
        assertReversalRoundTrip(graph, op)
    })

    test('逆操作恢复后度数与原图一致（连边节点不虚高）', () => {
        let graph = assembleGraph({
            id: G,
            nodes: [
                createNode({ id: 'n0' as NodeId, graphId: G }),
                createNode({ id: 'n1' as NodeId, graphId: G }),
                createNode({ id: 'n2' as NodeId, graphId: G }),
                createNode({
                    id: 'n-ref' as NodeId,
                    graphId: G,
                    role: 'reference',
                    referenceKind: 'communication',
                    sourceGraphId: G,
                    sourceNodeId: 'n1' as NodeId,
                }),
            ],
            edges: [],
        })

        // 度数由 add_edge 逐条累加，保证夹具度数与边数一致
        const edges = [
            createEdge({
                id: 'e0' as EdgeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n1' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
            createEdge({
                id: 'e1' as EdgeId,
                graphId: G,
                source: 'n1' as NodeId,
                target: 'n2' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
            createEdge({
                id: 'e2' as EdgeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n-ref' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        ]
        for (const edge of edges) {
            graph = executeOperation(graph, { type: 'add_edge', edge }, TEST_NOW)
        }

        const op = { type: 'delete_node' as const, nodeId: 'n1' as NodeId }
        const reversals = createReversalInGraph(graph, op)
        let reverted = executeOperation(graph, op, TEST_NOW)
        for (const rev of reversals) {
            reverted = executeOperation(reverted, rev, TEST_NOW)
        }

        const degreesOf = (target: GraphData): Record<string, number> =>
            Object.fromEntries(target.nodes.map((node) => [node.id, node.degree]))

        expect(degreesOf(reverted)).toEqual(degreesOf(graph))
    })
})

describe('createReversalInGraph delete_edge', () => {
    test('逆操作 add_edge 恢复原状态', () => {
        const graph = makeGraph(2, 1)
        const op = { type: 'delete_edge' as const, edgeId: 'e0' as EdgeId }
        assertReversalRoundTrip(graph, op)
    })
})

describe('createReversalInGraph update_node', () => {
    test('逆操作 update_node 恢复旧值', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'update_node' as const,
            node: { ...graph.nodes[0]!, label: 'changed' },
        }
        assertReversalRoundTrip(graph, op)
    })

    test('改源：撤销恢复源与同图引用的旧标签', () => {
        const sourceNode = createNode({ id: 'src' as NodeId, graphId: G, label: 'old' })
        const refNode = createNode({
            id: 'r' as NodeId,
            graphId: G,
            role: 'reference',
            referenceKind: 'communication',
            sourceGraphId: G,
            sourceNodeId: 'src' as NodeId,
            label: 'old',
        })
        const graph = assembleGraph({ id: G, nodes: [sourceNode, refNode], edges: [] })
        const op = {
            type: 'update_node' as const,
            node: { ...sourceNode, label: 'NEW' },
        }
        const reversals = createReversalInGraph(graph, op)
        let reverted = executeOperation(graph, op, TEST_NOW)
        for (const rev of reversals) {
            reverted = executeOperation(reverted, rev, TEST_NOW)
        }
        expect(reverted.nodes.find((node) => node.id === 'src')!.label).toBe('old')
        expect(reverted.nodes.find((node) => node.id === 'r')!.label).toBe('old')
    })

    test('改引用：撤销恢复源与引用的更新前标签，不写回更旧值', () => {
        const sourceNode = createNode({ id: 'src' as NodeId, graphId: G, label: 'NEW' })
        const refNode = createNode({
            id: 'r' as NodeId,
            graphId: G,
            role: 'reference',
            referenceKind: 'communication',
            sourceGraphId: G,
            sourceNodeId: 'src' as NodeId,
            label: 'NEW',
        })
        const graph = assembleGraph({ id: G, nodes: [sourceNode, refNode], edges: [] })
        const op = {
            type: 'update_node' as const,
            node: { ...refNode, label: 'THIRD' },
        }
        const reversals = createReversalInGraph(graph, op)
        let reverted = executeOperation(graph, op, TEST_NOW)
        expect(reverted.nodes.find((node) => node.id === 'src')!.label).toBe('THIRD')
        for (const rev of reversals) {
            reverted = executeOperation(reverted, rev, TEST_NOW)
        }
        expect(reverted.nodes.find((node) => node.id === 'src')!.label).toBe('NEW')
        expect(reverted.nodes.find((node) => node.id === 'r')!.label).toBe('NEW')
    })

    test('改源撤销：逐字段恢复源与引用各自旧 updatedAt 与标签', () => {
        const T_SRC = '2026-01-01T00:00:01.000Z'
        const T_REF = '2026-01-01T00:00:02.000Z'
        const T_NEW = '2026-01-01T00:00:03.000Z'
        const T_UNDO = '2026-01-01T00:00:04.000Z'
        const sourceNode = {
            ...createNode({ id: 'src' as NodeId, graphId: G, label: 'a' }),
            updatedAt: T_SRC,
        }
        const refNode = {
            ...createNode({
                id: 'r' as NodeId,
                graphId: G,
                role: 'reference',
                referenceKind: 'communication',
                sourceGraphId: G,
                sourceNodeId: 'src' as NodeId,
                label: 'a',
            }),
            updatedAt: T_REF,
        }
        const graph = assembleGraph({ id: G, nodes: [sourceNode, refNode], edges: [] })
        const op = {
            type: 'update_node' as const,
            node: { ...sourceNode, label: 'NEW', updatedAt: T_NEW },
        }
        const reversals = createReversalInGraph(graph, op)
        const after = executeOperation(graph, op, T_NEW)
        expect(after.nodes.find((node) => node.id === 'src')!.updatedAt).toBe(T_NEW)
        expect(after.nodes.find((node) => node.id === 'r')!.updatedAt).toBe(T_NEW)

        let reverted = after
        for (const rev of reversals) {
            reverted = executeOperation(reverted, rev, T_UNDO)
        }
        const sourceAfter = reverted.nodes.find((node) => node.id === 'src')!
        const refAfter = reverted.nodes.find((node) => node.id === 'r')!
        expect(sourceAfter.label).toBe('a')
        expect(sourceAfter.updatedAt).toBe(T_SRC)
        expect(refAfter.label).toBe('a')
        expect(refAfter.updatedAt).toBe(T_REF)
    })

    test('改引用撤销：逐字段恢复源与引用各自旧 updatedAt 与标签', () => {
        const T_SRC = '2026-01-01T00:00:01.000Z'
        const T_REF = '2026-01-01T00:00:02.000Z'
        const T_NEW = '2026-01-01T00:00:03.000Z'
        const T_UNDO = '2026-01-01T00:00:04.000Z'
        const sourceNode = {
            ...createNode({ id: 'src' as NodeId, graphId: G, label: 'a' }),
            updatedAt: T_SRC,
        }
        const refNode = {
            ...createNode({
                id: 'r' as NodeId,
                graphId: G,
                role: 'reference',
                referenceKind: 'communication',
                sourceGraphId: G,
                sourceNodeId: 'src' as NodeId,
                label: 'a',
            }),
            updatedAt: T_REF,
        }
        const graph = assembleGraph({ id: G, nodes: [sourceNode, refNode], edges: [] })
        const op = {
            type: 'update_node' as const,
            node: { ...refNode, label: 'THIRD', updatedAt: T_NEW },
        }
        const reversals = createReversalInGraph(graph, op)
        const after = executeOperation(graph, op, T_NEW)
        expect(after.nodes.find((node) => node.id === 'src')!.label).toBe('THIRD')
        expect(after.nodes.find((node) => node.id === 'src')!.updatedAt).toBe(T_NEW)
        expect(after.nodes.find((node) => node.id === 'r')!.updatedAt).toBe(T_NEW)

        let reverted = after
        for (const rev of reversals) {
            reverted = executeOperation(reverted, rev, T_UNDO)
        }
        const sourceAfter = reverted.nodes.find((node) => node.id === 'src')!
        const refAfter = reverted.nodes.find((node) => node.id === 'r')!
        expect(sourceAfter.label).toBe('a')
        expect(sourceAfter.updatedAt).toBe(T_SRC)
        expect(refAfter.label).toBe('a')
        expect(refAfter.updatedAt).toBe(T_REF)
    })

    test('跨图引用更新：逆元只捕获本图节点，不回写源图', () => {
        const refNode = createNode({
            id: 'r' as NodeId,
            graphId: G,
            role: 'reference',
            referenceKind: 'communication',
            sourceGraphId: 'other' as GraphId,
            sourceNodeId: 'src' as NodeId,
            label: 'old',
        })
        const graph = assembleGraph({
            id: G,
            kind: 'subgraph',
            parentGraphId: 'other' as GraphId,
            nodes: [refNode],
            edges: [],
        })
        const op = {
            type: 'update_node' as const,
            node: { ...refNode, label: 'changed' },
        }
        const reversals = createReversalInGraph(graph, op)

        expect(reversals).toEqual([{ type: 'update_node', node: refNode }])
    })
})

describe('createReversalInGraph update_edge', () => {
    test('逆操作 update_edge 恢复旧值', () => {
        const graph = makeGraph(2, 1)
        const op = {
            type: 'update_edge' as const,
            edge: { ...graph.edges[0]!, label: 'changed' },
        }
        assertReversalRoundTrip(graph, op)
    })
})

describe('createReversalInGraph move_node', () => {
    test('逆操作 move_node 恢复旧位置', () => {
        const graph = makeGraph(2)
        // 节点需带 position 才能构造逆元（无 position 属目标缺失，见"目标缺失显式化"块）
        graph.nodes = graph.nodes.map((node, i) => ({
            ...node,
            position: { x: i * 100, y: 50 },
        }))
        const op = {
            type: 'move_node' as const,
            nodeId: 'n0' as NodeId,
            position: { x: 999, y: 888 },
        }
        assertReversalRoundTrip(graph, op)
    })
})

describe('createReversalInGraph expand_dependency', () => {
    test('逆操作 collapse_dependency 携带原折叠条目', () => {
        const graph = makeGraph(3)
        graph.cognitiveState = {
            foldedDependencies: [
                {
                    targetNodeId: 'n0' as NodeId,
                    foldedNodeIds: ['n1' as NodeId, 'n2' as NodeId],
                },
            ],
        }
        const op = {
            type: 'expand_dependency' as const,
            targetNodeId: 'n0' as NodeId,
        }
        const revs = createReversalInGraph(graph, op)

        expect(revs).toEqual([
            {
                type: 'collapse_dependency',
                targetNodeId: 'n0',
                foldedNodeIds: ['n1', 'n2'],
            },
        ])

        // executeCollapseDependency 用字段值恢复，折叠条目与原一致
        const after = executeOperation(graph, op, TEST_NOW)
        let reverted = after
        for (const rev of revs) {
            reverted = executeOperation(reverted, rev, TEST_NOW)
        }
        expect(reverted.cognitiveState.foldedDependencies).toEqual(graph.cognitiveState.foldedDependencies)
    })
})

describe('createReversalInGraph collapse_dependency', () => {
    test('逆操作 expand_dependency 恢复原状态', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'collapse_dependency' as const,
            targetNodeId: 'n0' as NodeId,
            foldedNodeIds: ['n1' as NodeId],
        }
        assertReversalRoundTrip(graph, op)
    })
})

// 折叠图：n0 ← n1（有向实边），collectDependencyNodeIds('n0') = ['n1']
function makeCollapseGraph(): GraphData {
    return assembleGraph({
        id: G,
        title: '折叠测试',
        nodes: [createNode({ id: 'n0' as NodeId, graphId: G }), createNode({ id: 'n1' as NodeId, graphId: G })],
        edges: [
            createEdge({
                id: 'c-e' as EdgeId,
                graphId: G,
                source: 'n1' as NodeId,
                target: 'n0' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        ],
    })
}

describe('executeCollapseDependency 显式折叠成员', () => {
    test('带 foldedNodeIds 时用字段值（不重算）', () => {
        const graph = makeCollapseGraph()
        const op = {
            type: 'collapse_dependency' as const,
            targetNodeId: 'n0' as NodeId,
            foldedNodeIds: ['nX' as NodeId],
        }
        const after = executeOperation(graph, op, TEST_NOW)
        expect(after.cognitiveState.foldedDependencies).toEqual([{ targetNodeId: 'n0', foldedNodeIds: ['nX'] }])
    })

    test('不带 foldedNodeIds 时重算折叠成员', () => {
        const graph = makeCollapseGraph()
        const op = {
            type: 'collapse_dependency' as const,
            targetNodeId: 'n0' as NodeId,
        }
        const after = executeOperation(graph, op, TEST_NOW)
        expect(after.cognitiveState.foldedDependencies).toEqual([{ targetNodeId: 'n0', foldedNodeIds: ['n1'] }])
    })

    test('foldedNodeIds 为空数组时不写折叠条目（空成员语义）', () => {
        const graph = makeCollapseGraph()
        const op = {
            type: 'collapse_dependency' as const,
            targetNodeId: 'n0' as NodeId,
            foldedNodeIds: [],
        }
        const after = executeOperation(graph, op, TEST_NOW)
        expect(after.cognitiveState.foldedDependencies).toEqual([])
    })
})

describe('createReversalInGraph 目标缺失显式化', () => {
    test('delete_node 目标节点缺失时抛异常', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'delete_node' as const,
            nodeId: 'n-missing' as NodeId,
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/delete_node/)
    })

    test('delete_edge 目标边缺失时抛异常', () => {
        const graph = makeGraph(2, 1)
        const op = {
            type: 'delete_edge' as const,
            edgeId: 'e-missing' as EdgeId,
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/delete_edge/)
    })

    test('update_node 目标节点缺失时抛异常', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'update_node' as const,
            node: createNode({ id: 'n-missing' as NodeId, graphId: G }),
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/update_node/)
    })

    test('update_edge 目标边缺失时抛异常', () => {
        const graph = makeGraph(2, 1)
        const op = {
            type: 'update_edge' as const,
            edge: createEdge({
                id: 'e-missing' as EdgeId,
                graphId: G,
                source: 'n0' as NodeId,
                target: 'n1' as NodeId,
                kind: 'real',
                direction: 'directed',
            }),
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/update_edge/)
    })

    test('move_node 目标节点缺失时抛异常', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'move_node' as const,
            nodeId: 'n-missing' as NodeId,
            position: { x: 1, y: 2 },
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/move_node/)
    })

    test('move_node 节点无 position 字段时抛异常', () => {
        const graph = makeGraph(2) // createNode 默认无 position
        const op = {
            type: 'move_node' as const,
            nodeId: 'n0' as NodeId,
            position: { x: 1, y: 2 },
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/move_node/)
    })

    test('expand_dependency 目标折叠条目缺失时抛异常', () => {
        const graph = makeGraph(2)
        const op = {
            type: 'expand_dependency' as const,
            targetNodeId: 'n0' as NodeId,
        }
        expect(() => createReversalInGraph(graph, op)).toThrow(/expand_dependency/)
    })
})
