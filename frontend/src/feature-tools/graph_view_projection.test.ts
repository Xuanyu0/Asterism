/**
 * 图数据变化接线的单元测试。
 *
 * @remarks
 * 用真实 graphStore 的测试接缝造响应式引用替换；渲染层与尺寸过渡入口以假实现替换。
 */

import { nextTick } from 'vue'

import { resetGraphStoreForTests, setGraphViewIdForTests, useGraphStore } from '@/graph/graph_store'
import { attachGraphViewProjection, releaseGraphViewProjection } from './graph_view_projection'

import type { GraphData, GraphId } from '@my-project/graph-engine'

const { mockSyncFromGraphData, mockDeclareGraphSizeTransition } = vi.hoisted(() => ({
    mockSyncFromGraphData: vi.fn(),
    mockDeclareGraphSizeTransition: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ syncFromGraphData: mockSyncFromGraphData }),
}))

vi.mock('@/feature-tools/capabilities/visual-effect/declare_styles', () => ({
    declareGraphSizeTransition: mockDeclareGraphSizeTransition,
}))

function makeGraph(id: string): GraphData {
    return { id: id as GraphId } as unknown as GraphData
}

/** 把指定图设为当前视图。 */
function showGraph(id: string, graph: GraphData): void {
    useGraphStore().graphRegistry = new Map([[id, graph]])
    setGraphViewIdForTests(id)
}

/** 断言该图先声明尺寸过渡、后投影。 */
function expectProjectedAfterSize(graph: GraphData): void {
    expect(mockDeclareGraphSizeTransition).toHaveBeenCalledWith('graph-size', graph)
    expect(mockSyncFromGraphData).toHaveBeenCalledWith(graph)
    expect(mockDeclareGraphSizeTransition.mock.invocationCallOrder[0]!).toBeLessThan(
        mockSyncFromGraphData.mock.invocationCallOrder[0]!,
    )
}

beforeEach(() => {
    resetGraphStoreForTests()
    useGraphStore()
    vi.clearAllMocks()
})

afterEach(() => {
    releaseGraphViewProjection()
})

test('附加时立即对当前图先声明尺寸过渡再投影', () => {
    const graph = makeGraph('g1')
    showGraph('g1', graph)

    attachGraphViewProjection()

    expectProjectedAfterSize(graph)
})

test('引用替换时先声明尺寸过渡，后投影', async () => {
    const store = useGraphStore()
    showGraph('g1', makeGraph('g1'))
    attachGraphViewProjection()
    vi.clearAllMocks()

    const replaced = makeGraph('g1')
    store.graphRegistry = new Map([['g1', replaced]])
    await nextTick()

    expectProjectedAfterSize(replaced)
})

test('释放后不再响应替换', async () => {
    showGraph('g1', makeGraph('g1'))
    attachGraphViewProjection()
    vi.clearAllMocks()

    releaseGraphViewProjection()
    showGraph('g2', makeGraph('g2'))
    await nextTick()

    expect(mockDeclareGraphSizeTransition).not.toHaveBeenCalled()
    expect(mockSyncFromGraphData).not.toHaveBeenCalled()
})

test('首次附加时无当前图则静默', () => {
    attachGraphViewProjection()

    expect(mockDeclareGraphSizeTransition).not.toHaveBeenCalled()
    expect(mockSyncFromGraphData).not.toHaveBeenCalled()
})

test('视图变为空图时静默', async () => {
    showGraph('g1', makeGraph('g1'))
    attachGraphViewProjection()
    vi.clearAllMocks()

    setGraphViewIdForTests(null)
    await nextTick()

    expect(mockDeclareGraphSizeTransition).not.toHaveBeenCalled()
    expect(mockSyncFromGraphData).not.toHaveBeenCalled()
})

test('重复附加不叠加订阅，也不重复首次投影', async () => {
    showGraph('g1', makeGraph('g1'))

    attachGraphViewProjection()
    attachGraphViewProjection()

    expect(mockSyncFromGraphData).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    const replaced = makeGraph('g1')
    useGraphStore().graphRegistry = new Map([['g1', replaced]])
    await nextTick()

    expect(mockSyncFromGraphData).toHaveBeenCalledTimes(1)
    expect(mockSyncFromGraphData).toHaveBeenCalledWith(replaced)
})
