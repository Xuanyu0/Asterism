/**
 * 整树删除的集成测试：compose 输出批序断言 + applyBatches 完整执行。
 *
 * 删除的是以图级 parentGraphId 为基准的整棵图谱树；根图谱树为 undo/redo 边界，
 * 调用方（前端）须传 recordLog: false，本测试按该契约传参。
 */

import type { GraphData, GraphId, GraphRegistry } from '../../../src/types/graph_data'
import type { NodeId } from '../../../src/types/graph_data'

import type { OperationBatch } from '../../../src/types/compose_types'

import { deleteGraphTree } from '../../../src/compose/delete/delete_graph_tree'
import { applyBatches } from '../../../src/core/apply_batches'
import { createNode, assembleGraph } from '../../test_case_factory'

const R = 't-root' as GraphId
const C = 't-child' as GraphId
const GC = 't-grandchild' as GraphId
const OTHER = 't-other' as GraphId
const TEST_NOW = '2026-01-01T00:00:00.000Z'

/** 判别联合收窄辅助：断言为图内批后取 graph 字段。 */
function asInGraph(batch: OperationBatch): Extract<OperationBatch, { kind: 'inGraph' }> {
    return batch as Extract<OperationBatch, { kind: 'inGraph' }>
}

/** 三层树 R → C → GC，外加一棵无关树 OTHER。 */
function makeTreeRegistry(): GraphRegistry {
    const root = assembleGraph({
        id: R,
        title: '根',
        nodes: [createNode({ id: 'r1' as NodeId, graphId: R })],
        edges: [],
    })
    const child = assembleGraph({
        id: C,
        kind: 'subgraph',
        parentGraphId: R,
        title: '子图',
        nodes: [createNode({ id: 'c1' as NodeId, graphId: C })],
        edges: [],
    })
    const grandchild = assembleGraph({
        id: GC,
        kind: 'subgraph',
        parentGraphId: C,
        title: '孙图',
        nodes: [createNode({ id: 'gc1' as NodeId, graphId: GC })],
        edges: [],
    })
    const other = assembleGraph({
        id: OTHER,
        title: '无关树',
        nodes: [createNode({ id: 'o1' as NodeId, graphId: OTHER })],
        edges: [],
    })

    return new Map<GraphId, GraphData>([
        [R, root],
        [C, child],
        [GC, grandchild],
        [OTHER, other],
    ])
}

describe('deleteGraphTree', () => {
    test('三层树：后序批序（孙 → 子 → 根），每图一个清空批 + 紧随注销批', () => {
        const registry = makeTreeRegistry()
        const result = deleteGraphTree({ rootGraphId: R, registry })

        expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0)
        // 6 批：GC 清空 → GC 注销 → C 清空 → C 注销 → R 清空 → R 注销
        expect(result.batches).toHaveLength(6)

        expect(asInGraph(result.batches[0]!).graph.id).toBe(GC)
        expect(result.batches[0]!.operations).toEqual([{ type: 'delete_node', nodeId: 'gc1' }])
        expect(result.batches[1]!.kind).toBe('graphLevel')

        expect(asInGraph(result.batches[2]!).graph.id).toBe(C)
        expect(result.batches[2]!.operations).toEqual([{ type: 'delete_node', nodeId: 'c1' }])
        expect(result.batches[3]!.kind).toBe('graphLevel')

        expect(asInGraph(result.batches[4]!).graph.id).toBe(R)
        expect(result.batches[4]!.operations).toEqual([{ type: 'delete_node', nodeId: 'r1' }])
        expect(result.batches[5]!.kind).toBe('graphLevel')
    })

    test('注销批紧随其清空批：delete_graph 携带对应空图骨架', () => {
        const registry = makeTreeRegistry()
        const result = deleteGraphTree({ rootGraphId: R, registry })

        // 批 0/1 同为 GC：清空批后紧跟携带 GC 空骨架的注销批
        const unregister = result.batches[1]!
        const deleteOp = unregister.operations[0] as { type: 'delete_graph'; graph: GraphData }
        expect(deleteOp.type).toBe('delete_graph')
        expect(deleteOp.graph.id).toBe(GC)
        expect(deleteOp.graph.parentGraphId).toBe(C)
        expect(deleteOp.graph.nodes).toHaveLength(0)
    })

    test('空图：只产出图级注销批，不产出空清空批', () => {
        const emptyRoot = assembleGraph({ id: R, title: '空根', nodes: [], edges: [] })
        const emptyChild = assembleGraph({
            id: C,
            kind: 'subgraph',
            parentGraphId: R,
            title: '空子图',
            nodes: [],
            edges: [],
        })
        const registry = new Map<GraphId, GraphData>([
            [R, emptyRoot],
            [C, emptyChild],
        ])

        const result = deleteGraphTree({ rootGraphId: R, registry })

        // 2 批，均为图级注销；无空清空批
        expect(result.batches).toHaveLength(2)
        expect(result.batches.every((batch) => batch.kind === 'graphLevel')).toBe(true)
    })

    test('rootGraphId 不在 registry：DELETE_GRAPH_TREE_TARGET_NOT_FOUND 且 batches 为空', () => {
        const registry = makeTreeRegistry()
        const result = deleteGraphTree({ rootGraphId: 'ghost' as GraphId, registry })

        expect(result.batches).toHaveLength(0)
        expect(result.issues[0]?.severity).toBe('error')
        expect(result.issues[0]?.code).toBe('DELETE_GRAPH_TREE_TARGET_NOT_FOUND')
        expect(result.issues[0]?.message).toContain('ghost')
    })

    test('集成：applyBatches 执行后整树消失，无关树保留', () => {
        const registry = makeTreeRegistry()
        const result = deleteGraphTree({ rootGraphId: R, registry })
        expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0)

        const applied = applyBatches(registry, result.batches, {
            executedAt: TEST_NOW,
            recordLog: false,
        })

        expect(applied.validation.valid).toBe(true)
        expect(applied.registry.has(R)).toBe(false)
        expect(applied.registry.has(C)).toBe(false)
        expect(applied.registry.has(GC)).toBe(false)
        expect(applied.registry.has(OTHER)).toBe(true)

        // 入参注册表未被修改（纯函数）
        expect(registry.has(R)).toBe(true)
    })
})
