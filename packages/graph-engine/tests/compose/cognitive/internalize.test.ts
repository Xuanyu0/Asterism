/**
 * internalize.test.ts
 *
 * 内化操作测试。覆盖原子/抽象/引用/混合四种节点类型。
 */

import type { EdgeId, GraphData, GraphId, GraphRegistry, NodeId } from '../../../src/types/graph_data'
import type { OperationBatch } from '../../../src/types/compose_types'
import type { AtomicOperationInGraph } from '../../../src/types/atomic_operations'
import { internalize } from '../../../src/compose/cognitive/internalize'
import { applyBatches } from '../../../src/core/apply_batches'
import {
    createInternalizeInputGraph,
    createInternalizeAbstractInputGraph,
    createCommonLayerGraph,
    createNode,
    createEdge,
    assembleGraph,
} from '../../test_case_factory'

const R = new Map()

/** 按图 ID 查找 inGraph 批。 */
function findBatch(batches: OperationBatch[], graphId: GraphId): OperationBatch | undefined {
    return batches.find((b) => b.kind === 'inGraph' && b.graph.id === graphId)
}

describe('internalize', () => {
    test('混合输入（知识节点迁移 + 引用节点自动删除）', () => {
        const graph = createInternalizeInputGraph()
        const common = createCommonLayerGraph()
        const result = internalize({
            nodeIds: ['int-K1', 'int-K2', 'int-Ref'] as NodeId[],
            parentGraph: graph,
            commonLayer: common,
            lookupGraph: () => undefined,
            nodeRadiusOverrides: R,
        })
        expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0)
        // 纯图内批（无 graphLevel 批）
        expect(result.batches.every((b) => b.kind === 'inGraph')).toBe(true)

        // 父图批含 delete_node（知识节点和引用节点）
        const parentBatch = findBatch(result.batches, graph.id)!
        expect(parentBatch.operations.some((op) => op.type === 'delete_node')).toBe(true)
        // 常识层批含 add_node（只含知识节点）
        const commonBatch = findBatch(result.batches, common.id)!
        expect(commonBatch.operations.filter((op) => op.type === 'add_node').length).toBe(2) // K1, K2
    })

    test('纯引用节点（全部自动删除）', () => {
        const graph = assembleGraph({
            id: 'test-int-ref' as GraphId,
            nodes: [
                createNode({
                    id: 'r1' as NodeId,
                    graphId: 'test-int-ref' as GraphId,
                    role: 'reference',
                    referenceKind: 'heuristic',
                    sourceGraphId: 'g' as GraphId,
                    sourceNodeId: 's' as NodeId,
                }),
                createNode({
                    id: 'r2' as NodeId,
                    graphId: 'test-int-ref' as GraphId,
                    role: 'reference',
                    referenceKind: 'communication',
                    sourceGraphId: 'g' as GraphId,
                    sourceNodeId: 's2' as NodeId,
                }),
            ],
            edges: [],
        })
        const common = createCommonLayerGraph()
        const result = internalize({
            nodeIds: ['r1', 'r2'] as NodeId[],
            parentGraph: graph,
            commonLayer: common,
            lookupGraph: () => undefined,
            nodeRadiusOverrides: R,
        })
        // 全为引用节点 → error，无任何批次产出
        expect(result.issues.some((i) => i.severity === 'error')).toBe(true)
        expect(result.batches).toHaveLength(0)
    })

    test('抽象节点内化（含子图 DFS）', () => {
        const graph = createInternalizeAbstractInputGraph()
        const common = createCommonLayerGraph()
        const result = internalize({
            nodeIds: ['int-abs' as NodeId],
            parentGraph: graph,
            commonLayer: common,
            lookupGraph: () => undefined,
            nodeRadiusOverrides: R,
        })
        expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0)
        // 有 warning 提示沟通节点将被删除
        expect(result.issues.some((i) => i.severity === 'warning')).toBe(true)
    })

    test('常识层位置散布（scatterInCircle 递增）', () => {
        const graph = assembleGraph({
            id: 'test-int-sct' as GraphId,
            nodes: [
                createNode({
                    id: 'k1' as NodeId,
                    graphId: 'test-int-sct' as GraphId,
                }),
                createNode({
                    id: 'k2' as NodeId,
                    graphId: 'test-int-sct' as GraphId,
                }),
                createNode({
                    id: 'k3' as NodeId,
                    graphId: 'test-int-sct' as GraphId,
                }),
            ],
            edges: [],
        })
        const common = createCommonLayerGraph()
        const result = internalize({
            nodeIds: ['k1', 'k2', 'k3'] as NodeId[],
            parentGraph: graph,
            commonLayer: common,
            lookupGraph: () => undefined,
            nodeRadiusOverrides: R,
        })
        expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0)
        const commonBatch = findBatch(result.batches, common.id)!
        expect(commonBatch.operations.filter((op) => op.type === 'add_node')).toHaveLength(3)
        // position 各不相同（不碰撞）
        const positions = commonBatch.operations
            .filter((op) => op.type === 'add_node')
            .map((op: any) => op.node.position as { x: number; y: number })
        for (let i = 0; i < positions.length; i++) {
            for (let j = i + 1; j < positions.length; j++) {
                expect(positions[i]).not.toEqual(positions[j])
            }
        }
    })

    test('相邻节点共享边去重：默认 recordLog 不抛异常，与 recordLog:false 结果一致并可撤销', () => {
        const graphId = 'int-adj' as GraphId
        const commonId = 'graph-common' as GraphId
        const graph = assembleGraph({
            id: graphId,
            nodes: [
                createNode({ id: 'k1' as NodeId, graphId, label: 'k1' }),
                createNode({ id: 'k2' as NodeId, graphId, label: 'k2' }),
            ],
            edges: [
                createEdge({
                    id: 'e12' as EdgeId,
                    graphId,
                    source: 'k1' as NodeId,
                    target: 'k2' as NodeId,
                    kind: 'real',
                    direction: 'undirected',
                }),
            ],
        })
        const common = createCommonLayerGraph(commonId)
        const composed = internalize({
            nodeIds: ['k1', 'k2'] as NodeId[],
            parentGraph: graph,
            commonLayer: common,
            lookupGraph: () => undefined,
            nodeRadiusOverrides: R,
        })
        expect(composed.issues.filter((i) => i.severity === 'error')).toHaveLength(0)

        const parentBatch = findBatch(composed.batches, graphId)!
        const deleteEdgeOps = parentBatch.operations.filter((op) => op.type === 'delete_edge')
        expect(deleteEdgeOps).toEqual([{ type: 'delete_edge', edgeId: 'e12' }])

        const baseRegistry: GraphRegistry = new Map([
            [graph.id, graph],
            [common.id, common],
        ])
        const T0 = '2026-01-01T00:00:00.000Z'
        const T1 = '2026-01-01T00:00:01.000Z'

        const logged = applyBatches(baseRegistry, composed.batches, { executedAt: T0 })
        expect(logged.validation.valid).toBe(true)

        const noLog = applyBatches(baseRegistry, composed.batches, {
            executedAt: T0,
            recordLog: false,
        })
        expect(noLog.validation.valid).toBe(true)
        expect(noLog.reversalBatches).toHaveLength(0)
        expect(logged.registry.get(graphId)).toEqual(noLog.registry.get(graphId))
        expect(logged.registry.get(commonId)).toEqual(noLog.registry.get(commonId))

        const undoBatches: OperationBatch[] = logged.reversalBatches.map((item) => ({
            kind: 'inGraph',
            graph: logged.registry.get(item.graphId)!,
            operations: item.operations as AtomicOperationInGraph[],
        }))
        const undone = applyBatches(logged.registry, undoBatches, { executedAt: T1 })
        expect(undone.validation.valid).toBe(true)
        const restoredParent = undone.registry.get(graphId)!
        expect(restoredParent.nodes.map((n) => n.id).sort()).toEqual(['k1', 'k2'])
        expect(restoredParent.edges.map((e) => e.id)).toEqual(['e12'])
        expect(undone.registry.get(commonId)!.nodes).toHaveLength(0)
    })

    test('混合选择（知识 + 相邻引用）默认 recordLog 可执行且与 recordLog:false 一致', () => {
        const graph = createInternalizeInputGraph()
        const commonId = 'graph-common' as GraphId
        const common = createCommonLayerGraph(commonId)
        const rootGraph = assembleGraph({
            id: 'graph-parent' as GraphId,
            nodes: [createNode({ id: 'parent-node' as NodeId, graphId: 'graph-parent' as GraphId })],
            edges: [],
        })
        const composed = internalize({
            nodeIds: ['int-K1', 'int-K2', 'int-Ref'] as NodeId[],
            parentGraph: graph,
            commonLayer: common,
            lookupGraph: () => undefined,
            nodeRadiusOverrides: R,
        })
        expect(composed.issues.filter((i) => i.severity === 'error')).toHaveLength(0)

        const baseRegistry: GraphRegistry = new Map<GraphId, GraphData>([
            ['graph-parent' as GraphId, rootGraph],
            [graph.id, graph],
            [common.id, common],
        ])
        const T0 = '2026-01-01T00:00:00.000Z'

        const logged = applyBatches(baseRegistry, composed.batches, { executedAt: T0 })
        expect(logged.validation.valid).toBe(true)
        const noLog = applyBatches(baseRegistry, composed.batches, {
            executedAt: T0,
            recordLog: false,
        })
        expect(noLog.validation.valid).toBe(true)
        expect(logged.registry.get(graph.id)).toEqual(noLog.registry.get(graph.id))
        expect(logged.registry.get(common.id)).toEqual(noLog.registry.get(common.id))
        expect(logged.registry.get(graph.id)!.nodes).toHaveLength(0)
        expect(
            logged.registry
                .get(common.id)!
                .nodes.map((n) => n.id)
                .sort(),
        ).toEqual(['int-K1', 'int-K2'])
    })
})
