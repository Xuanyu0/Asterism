/**
 * pipeline.test.ts
 *
 * 测试 applyBatch 事务流水线。
 */

import { applyBatch } from '../src/core/apply_batch'
import type { GraphData } from '../src/types/graph_data'
import type { AtomicOperationInGraph } from '../src/types/atomic_operations'

const TEST_NOW = '2026-01-01T00:00:00.000Z'

function emptyGraph(): GraphData {
    return {
        id: 'test-graph',
        kind: 'root',
        title: 'Test',
        nodes: [],
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}

function addNodeOp(id: string, label: string): AtomicOperationInGraph {
    return {
        type: 'add_node',
        node: {
            id,
            graphId: 'test-graph',
            role: 'knowledge',
            kind: 'real',
            label,
            degree: 0,
        },
    }
}

// ═══════════ applyBatch ═══════════

describe('applyBatch', () => {
    test('executes all ops when all valid', () => {
        const graph = emptyGraph()
        const ops = [addNodeOp('a', 'Node A'), addNodeOp('b', 'Node B')]

        const result = applyBatch(graph, ops, { executedAt: TEST_NOW })

        expect(result.validation.valid).toBe(true)
        expect(result.graph.nodes).toHaveLength(2)
        expect(result.results).toHaveLength(2)
        expect(result.graph.nodes[0].id).toBe('a')
        expect(result.graph.nodes[1].id).toBe('b')
    })

    test('returns original graph unchanged on validation failure', () => {
        const graph = emptyGraph()
        const graphWithA = applyBatch(graph, [addNodeOp('a', 'Node A')], {
            executedAt: TEST_NOW,
        }).graph

        // 尝试添加重复节点
        const ops = [addNodeOp('a', 'Duplicate Node A')]
        const result = applyBatch(graphWithA, ops, { executedAt: TEST_NOW })

        expect(result.validation.valid).toBe(false)
        expect(result.graph).toBe(graphWithA) // 原样返回
        expect(result.graph.nodes).toHaveLength(1)
    })

    test('returned graph unchanged on dryRun', () => {
        const graph = emptyGraph()
        const ops = [addNodeOp('a', 'Node A')]

        const result = applyBatch(graph, ops, {
            executedAt: TEST_NOW,
            dryRun: true,
        })

        expect(result.validation.valid).toBe(true)
        expect(result.graph).toBe(graph) // 入参原封不动
        expect(result.graph.nodes).toHaveLength(0) // 未执行
    })

    test('stops on first failure with stopOnFirst', () => {
        const graph = emptyGraph()
        const ops: AtomicOperationInGraph[] = [
            { type: 'delete_node', nodeId: 'n-x' }, // 不存在 → Phase 1 NODE_NOT_FOUND
            addNodeOp('y', 'Valid'),
        ]

        const result = applyBatch(graph, ops, {
            executedAt: TEST_NOW,
            stopOnFirst: true,
        })

        // stopOnFirst 只作用于 Phase 1 逐条前提校验：第一个失败即停
        expect(result.validation.valid).toBe(false)
        expect(result.results).toHaveLength(1)
    })

    test('stopOnFirst 全部通过：validate-all-first 下不截断、全部操作完成', () => {
        const graph = emptyGraph()
        // add_edge 无 Phase 1 前提（端点存在性由 Phase 3 兜底）：三个操作对原图逐条校验
        // 全部通过，执行后结果图合法——验证无失败时 stopOnFirst 不截断、全部操作完成。
        const ops: AtomicOperationInGraph[] = [
            addNodeOp('x', 'Node X'),
            addNodeOp('y', 'Node Y'),
            {
                type: 'add_edge',
                edge: {
                    id: 'e0',
                    graphId: 'test-graph',
                    source: 'x',
                    target: 'y',
                    kind: 'real',
                    direction: 'directed',
                    label: '',
                },
            },
        ]

        const result = applyBatch(graph, ops, {
            executedAt: TEST_NOW,
            stopOnFirst: true,
        })

        expect(result.validation.valid).toBe(true)
        expect(result.results).toHaveLength(3)
        expect(result.graph.nodes).toHaveLength(2)
        expect(result.graph.edges).toHaveLength(1)
    })

    test('结果图重复节点 id 由 Phase 3 拦截（不再依赖 Phase 1）', () => {
        const graph = emptyGraph()
        const ops = [addNodeOp('x', 'Valid'), addNodeOp('x', 'Dupe')]

        const result = applyBatch(graph, ops, { executedAt: TEST_NOW })

        // 重复 id 是结果图性质：Phase 1 对原图逐条校验均通过，Phase 3 检出后整批丢弃
        expect(result.validation.valid).toBe(false)
        expect(result.validation.issues.some((i) => i.code === 'NODE_ID_DUPLICATED')).toBe(true)
        expect(result.graph).toBe(graph)
    })

    test('validation fails when op violates rules on original graph', () => {
        const graph = emptyGraph()
        const graphWithX = applyBatch(graph, [addNodeOp('x', 'Node X')], {
            executedAt: TEST_NOW,
        }).graph

        // x 已在图中，再添加同 ID 节点 → 校验失败
        const ops = [addNodeOp('y', 'Node Y'), addNodeOp('x', 'Dupe')]
        const result = applyBatch(graphWithX, ops, { executedAt: TEST_NOW })

        expect(result.validation.valid).toBe(false)
        expect(result.graph).toBe(graphWithX)
        expect(result.results).toHaveLength(2)
        expect(result.validation.issues.length).toBeGreaterThanOrEqual(1)
    })

    test('returns empty results for empty ops', () => {
        const graph = emptyGraph()

        const result = applyBatch(graph, [], { executedAt: TEST_NOW })

        expect(result.validation.valid).toBe(true)
        expect(result.results).toHaveLength(0)
        expect(result.graph).toBe(graph)
    })
})
