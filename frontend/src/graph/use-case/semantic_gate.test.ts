/**
 * 语义 gate 的单元测试：添加节点允许空标签、碰撞仍拦截，边资格查询不写校验状态。
 */

import { resetGraphStoreForTests, useGraphStore } from '@/graph/graph_store'
import { registerGraph } from '@/graph/utils/graph_registry'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { collectEdgeAdditionIssues, collectRootTitleIssues, gateNodeAddition } from './semantic_gate'

import type { EdgeData, GraphData, GraphId, KnowledgeNodeData } from '@my-project/graph-engine'

let golden: GraphData

beforeEach(async () => {
    resetGraphStoreForTests()
    golden = await createGoldenTestGraphV2()
})

describe('gateNodeAddition', () => {
    function candidate(position: { x: number; y: number }): KnowledgeNodeData {
        return {
            role: 'knowledge',
            id: 'new-node',
            graphId: golden.id,
            kind: 'real',
            label: '',
            summary: '',
            degree: 0,
            position,
        }
    }

    test('空标签不被拒绝：无碰撞时通过且不写校验状态', () => {
        const result = gateNodeAddition({ graph: golden, node: candidate({ x: 2000, y: 2000 }) })

        expect(result).toEqual({ blocked: false, message: null, issues: [] })
        expect(useGraphStore().lastValidationResult).toBeNull()
    })

    test('碰撞仍拦截并写入校验状态', () => {
        const result = gateNodeAddition({ graph: golden, node: candidate({ x: 50, y: 200 }) })

        expect(result.blocked).toBe(true)
        expect(result.issues.some((issue) => issue.code === 'NODE_COLLISION')).toBe(true)
        expect(useGraphStore().lastValidationResult?.issues.some((issue) => issue.code === 'NODE_COLLISION')).toBe(true)
    })
})

describe('collectRootTitleIssues', () => {
    test('空标题与根图重名分别产出 EMPTY_TITLE / TITLE_DUPLICATE，且不写 store 校验状态', () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, {
            ...golden,
            id: 'root-a' as GraphId,
            kind: 'root',
            title: '同名根图',
        })
        const sentinel = { valid: true, issues: [] }
        store.lastValidationResult = sentinel

        expect(
            collectRootTitleIssues({
                registry: store.graphRegistry,
                graphId: 'root-new' as GraphId,
                title: '同名根图',
            }).map((issue) => issue.code),
        ).toEqual(['TITLE_DUPLICATE'])

        expect(
            collectRootTitleIssues({
                registry: store.graphRegistry,
                graphId: 'root-new' as GraphId,
                title: '   ',
            }).map((issue) => issue.code),
        ).toEqual(['EMPTY_TITLE'])

        // 排除自身：同一根图保持当前标题不报重名
        expect(
            collectRootTitleIssues({
                registry: store.graphRegistry,
                graphId: 'root-a' as GraphId,
                title: '同名根图',
            }),
        ).toEqual([])

        expect(store.lastValidationResult).toBe(sentinel)
    })
})

describe('collectEdgeAdditionIssues', () => {
    test('发现虚节点边类型违规且不写 store 校验状态', () => {
        const store = useGraphStore()
        const sentinel = { valid: true, issues: [] }
        store.lastValidationResult = sentinel
        const edge: EdgeData = {
            id: 'edge-candidate',
            graphId: golden.id,
            source: 'node-g1',
            target: 'node-g4',
            kind: 'real',
            direction: 'directed',
            label: '',
        }

        const issues = collectEdgeAdditionIssues({ graph: golden, edge })

        expect(issues.some((issue) => issue.code === 'VIRTUAL_NODE_EDGE_TYPE_INVALID')).toBe(true)
        expect(store.lastValidationResult).toBe(sentinel)
    })
})
