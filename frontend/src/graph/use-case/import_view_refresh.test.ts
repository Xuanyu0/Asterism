/**
 * 同 ID 导入后的界面刷新集成测试（R04）。
 *
 * @remarks
 * 覆盖导入成功后 store.graphView、面包屑与图投影 watcher 无需重载即更新为新图。
 * 渲染层与尺寸过渡入口以假实现替换，只验证投影被重新触发并收到新图；
 * 每用例清理两个介质与 store 单例，并释放投影订阅。
 */

import { nextTick } from 'vue'

import type { GraphData, GraphId, NodeId } from '@my-project/graph-engine'

import { commitGraphs } from '@/persistence'
import * as graphMedium from '@/persistence/medium/indexed_db'
import * as viewMedium from '@/persistence/medium/local_storage'
import { resetGraphStoreForTests, useGraphStore } from '@/graph/graph_store'
import { createNode } from '@/dev/test_case_factory'

import { useGraphImport } from './import_graphs'
import { useLifecycle } from './useLifecycle'
import { useNavigation } from './useNavigation'

import { attachGraphViewProjection, releaseGraphViewProjection } from '@/feature-tools/graph_view_projection'

const { mockDeclareGraphSizeTransition, mockSyncFromGraphData } = vi.hoisted(() => ({
    mockDeclareGraphSizeTransition: vi.fn(),
    mockSyncFromGraphData: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ syncFromGraphData: mockSyncFromGraphData }),
}))

vi.mock('@/feature-tools/capabilities/visual-effect/declare_styles', () => ({
    declareGraphSizeTransition: mockDeclareGraphSizeTransition,
}))

describe('同 ID 导入后的视图刷新（R04）', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        viewMedium.resetMediumForTests()
        await graphMedium.resetMediumForTests()
        vi.restoreAllMocks()
        vi.clearAllMocks()
    })

    afterEach(() => {
        releaseGraphViewProjection()
    })

    afterAll(async () => {
        viewMedium.resetMediumForTests()
        await graphMedium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('导入成功后 graphView、面包屑与画布投影无需重载即更新', async () => {
        const oldGraph: GraphData = {
            id: 'graph-r04' as GraphId,
            kind: 'root',
            title: '旧图标题',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        await commitGraphs({ upserts: [oldGraph], deletes: [] })
        await useLifecycle().registerAllGraphs()

        const store = useGraphStore()
        expect(await store.loadGraphToView('graph-r04' as GraphId)).toBe(true)
        const navigation = useNavigation()
        expect(navigation.breadcrumb.value[0]?.title).toBe('旧图标题')

        attachGraphViewProjection()
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(expect.objectContaining({ title: '旧图标题' }))
        vi.clearAllMocks()

        const importedGraph: GraphData = {
            ...oldGraph,
            title: 'Imported',
            nodes: [createNode({ id: 'Z' as NodeId, graphId: oldGraph.id, label: '新节点 Z' })],
        }
        const file = makeFile(JSON.stringify({ format: 1, graphs: [importedGraph] }))

        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: true })
        await nextTick()

        expect(store.graphView?.title).toBe('Imported')
        expect(store.graphView?.nodes.map((node) => node.id)).toEqual(['Z'])
        expect(navigation.breadcrumb.value[0]?.title).toBe('Imported')
        expect(mockDeclareGraphSizeTransition).toHaveBeenCalledWith('graph-size', store.graphView)
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(store.graphView)
    })
})

/** 用真实 File 承载信封文本（Blob.text 由 tests/setup.ts 补齐）。 */
function makeFile(content: string): File {
    return new File([content], 'envelope.json', { type: 'application/json' })
}
