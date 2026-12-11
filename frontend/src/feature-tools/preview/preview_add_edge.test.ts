/**
 * previewAddEdge 的单元测试：不碰撞对、单端 / 两端碰撞、degree +1、透传与入参隔离。
 */

import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import * as medium from '@/persistence/medium/indexed_db'
import { previewAddEdge, previewAddEdgeGrowth } from './preview_add_edge'

import type { EdgeData, GraphData, GraphId, NodeData, NodeId } from '@my-project/graph-engine'

describe('previewAddEdge', () => {
    let golden: GraphData

    beforeEach(async () => {
        await medium.resetMediumForTests()
        golden = await createGoldenTestGraphV2()
    })

    describe('金牌图（稀疏）', () => {
        test('不碰撞对返回 valid 且两端 false，previewGraph 含新边', async () => {
            const result = previewAddEdge(golden, {
                sourceId: 'node-g1' as NodeId,
                targetId: 'node-g6' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(result.valid).toBe(true)
            expect(result.sourceCollides).toBe(false)
            expect(result.targetCollides).toBe(false)
            expect(result.previewGraph.edges.length).toBe(golden.edges.length + 1)
            expect(
                result.previewGraph.edges.some((edge) => edge.source === 'node-g1' && edge.target === 'node-g6'),
            ).toBe(true)
        })

        test('previewGraph 中 source/target degree 比原图 +1，其他节点不变', async () => {
            const result = previewAddEdge(golden, {
                sourceId: 'node-g1' as NodeId,
                targetId: 'node-g6' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            const g1 = result.previewGraph.nodes.find((node) => node.id === 'node-g1')
            const g6 = result.previewGraph.nodes.find((node) => node.id === 'node-g6')
            const g2 = result.previewGraph.nodes.find((node) => node.id === 'node-g2')

            expect(g1?.degree).toBe(3) // 原 2
            expect(g6?.degree).toBe(2) // 原 1
            expect(g2?.degree).toBe(2) // 不变
        })

        test('不修改入参 graph', async () => {
            const edgesBefore = golden.edges.length

            const result = previewAddEdge(golden, {
                sourceId: 'node-g1' as NodeId,
                targetId: 'node-g6' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(golden.edges.length).toBe(edgesBefore)
            expect(golden.nodes.find((node) => node.id === 'node-g1')?.degree).toBe(2)
            expect(result.previewGraph).not.toBe(golden)
        })

        test('kind / direction 透传到新边', async () => {
            const result = previewAddEdge(golden, {
                sourceId: 'node-g2' as NodeId,
                targetId: 'node-g6' as NodeId,
                kind: 'virtual',
                direction: 'undirected',
            })

            expect(result.valid).toBe(true)

            const edge = result.previewGraph.edges.find((e) => e.source === 'node-g2' && e.target === 'node-g6')
            expect(edge?.kind).toBe('virtual')
            expect(edge?.direction).toBe('undirected')
        })

        test('端点不存在时返回 valid: false 且碰撞布尔为 false', async () => {
            const result = previewAddEdge(golden, {
                sourceId: 'node-g1' as NodeId,
                targetId: 'node-missing' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(result.valid).toBe(false)
            expect(result.sourceCollides).toBe(false)
            expect(result.targetCollides).toBe(false)
            expect(result.previewGraph.edges.length).toBe(golden.edges.length)
        })
    })

    describe('自定义密集图（碰撞）', () => {
        // 加边前各节点互不重叠（degree 0 时 minDist = 84）；加边后端点 degree+1，
        // 半径扩大为 unitDistance * sqrt(1 + degree)，与 90 距离的邻居重叠
        test('两端都与各自邻居碰撞', async () => {
            const graph = buildGraph([node('s', 0, 0), node('t', 300, 0), node('x', 90, 0), node('y', 210, 0)])

            const result = previewAddEdge(graph, {
                sourceId: 's' as NodeId,
                targetId: 't' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(result.valid).toBe(true)
            expect(result.sourceCollides).toBe(true)
            expect(result.targetCollides).toBe(true)
        })

        test('仅 source 端碰撞', async () => {
            const graph = buildGraph([node('s', 0, 0), node('t', 300, 0), node('x', 90, 0)])

            const result = previewAddEdge(graph, {
                sourceId: 's' as NodeId,
                targetId: 't' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(result.sourceCollides).toBe(true)
            expect(result.targetCollides).toBe(false)
        })

        test('仅 target 端碰撞', async () => {
            const graph = buildGraph([node('s', 0, 0), node('t', 300, 0), node('y', 210, 0)])

            const result = previewAddEdge(graph, {
                sourceId: 's' as NodeId,
                targetId: 't' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(result.sourceCollides).toBe(false)
            expect(result.targetCollides).toBe(true)
        })

        test('source 与 target 互碰（回归：B2 误放行）', async () => {
            // s(0,0) 与 t(100,0) 相距 100。加边后两者 degree 1、
            // 半径 = 42*sqrt(2) ≈ 59.4，半径和 ≈ 118.8 > 100 → 视觉重叠。
            // 修复前 hasCollisionAt 排除对端 → 误判无碰撞 → 点击执行。
            const graph = buildGraph([node('s', 0, 0), node('t', 100, 0)])

            const result = previewAddEdge(graph, {
                sourceId: 's' as NodeId,
                targetId: 't' as NodeId,
                kind: 'real',
                direction: 'directed',
            })

            expect(result.valid).toBe(true)
            expect(result.sourceCollides).toBe(true)
            expect(result.targetCollides).toBe(true)
        })
    })
})

// ── 私有辅助：构造测试图 ──

function buildGraph(nodes: NodeData[], edges: EdgeData[] = []): GraphData {
    return {
        id: 'graph-test' as GraphId,
        kind: 'root',
        title: '测试图',
        nodes,
        edges,
        cognitiveState: { foldedDependencies: [] },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    }
}

function node(id: string, x: number, y: number): NodeData {
    return {
        id: id as NodeId,
        graphId: 'graph-test' as GraphId,
        role: 'knowledge',
        kind: 'real',
        label: id,
        degree: 0,
        position: { x, y },
    }
}

describe('previewAddEdgeGrowth', () => {
    let golden: GraphData

    beforeEach(async () => {
        await medium.resetMediumForTests()
        golden = await createGoldenTestGraphV2()
    })

    test('valid：追加透明端点并把新增边改为指向端点', () => {
        const result = previewAddEdgeGrowth(golden, {
            sourceId: 'node-g1' as NodeId,
            targetId: 'node-g6' as NodeId,
            kind: 'real',
            direction: 'directed',
        })

        expect(result.valid).toBe(true)
        expect(result.endpointId).not.toBeNull()

        const endpoint = result.previewGraph.nodes.find((node) => node.id === result.endpointId)
        expect(endpoint).toBeDefined()
        expect(endpoint?.label).toBe('')
        expect(endpoint?.position).toEqual({ x: 350, y: 500 })

        const addedEdge = result.previewGraph.edges.find(
            (edge) => edge.source === 'node-g1' && edge.target === result.endpointId,
        )
        expect(addedEdge).toBeDefined()
        expect(result.from).toEqual({ x: 50, y: 200 })
        expect(result.to).toEqual({ x: 350, y: 500 })
    })

    test('端点克隆目标 degree，预览边宽与最终一致', () => {
        const result = previewAddEdgeGrowth(golden, {
            sourceId: 'node-g1' as NodeId,
            targetId: 'node-g6' as NodeId,
            kind: 'real',
            direction: 'directed',
        })

        const endpoint = result.previewGraph.nodes.find((node) => node.id === result.endpointId)
        const target = result.previewGraph.nodes.find((node) => node.id === 'node-g6')
        expect(endpoint?.degree).toBe(target?.degree)
    })

    test('valid=false 时端点与动画位置为 null', () => {
        const result = previewAddEdgeGrowth(golden, {
            sourceId: 'node-g1' as NodeId,
            targetId: 'node-missing' as NodeId,
            kind: 'real',
            direction: 'directed',
        })

        expect(result.valid).toBe(false)
        expect(result.endpointId).toBeNull()
        expect(result.from).toBeNull()
        expect(result.to).toBeNull()
    })
})
