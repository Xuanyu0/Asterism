/**
 * 添加边工具（createAddEdgeTool）的命令与行为测试。
 *
 * @remarks
 * 绑定表已归入族级 config，工具只暴露命令；测试直接构造观测传给命令并断言其行为。
 * 悬停命中在工具内部收窄，故节点悬停传节点观测，其余走清空预览命令。
 * 视觉断言只看语义声明与 owner 划分，属性值由效果层单测覆盖。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { createAddEdgeTool, useAddEdgeTool } from './add_edge'

import type { Hit, Point, EventRuntimeData } from '@/input/types'

const {
    mockPreviewAddEdge,
    mockPreviewAddEdgeGrowth,
    mockSyncFromGraphData,
    mockSetNodePosition,
    mockPlayNodeMotion,
    mockDeclareCandidateStyle,
    mockDeclareSelectedStyle,
    mockDeclarePlaceholderStyle,
    mockDeclareWarningStyle,
    mockDeclareGraphSizeTransition,
} = vi.hoisted(() => ({
    mockPreviewAddEdge: vi.fn(),
    mockPreviewAddEdgeGrowth: vi.fn(),
    mockSyncFromGraphData: vi.fn(),
    mockSetNodePosition: vi.fn(),
    mockPlayNodeMotion: vi.fn(),
    mockDeclareCandidateStyle: vi.fn(),
    mockDeclareSelectedStyle: vi.fn(),
    mockDeclarePlaceholderStyle: vi.fn(),
    mockDeclareWarningStyle: vi.fn(),
    mockDeclareGraphSizeTransition: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: mockSyncFromGraphData,
        setNodePosition: mockSetNodePosition,
    }),
}))

vi.mock('@/feature-tools/capabilities/visual-effect/motion_playback', () => ({
    playNodeMotion: mockPlayNodeMotion,
}))

vi.mock('@/feature-tools/capabilities/visual-effect/declare_styles', () => ({
    declareCandidateStyle: mockDeclareCandidateStyle,
    declareSelectedStyle: mockDeclareSelectedStyle,
    declarePlaceholderStyle: mockDeclarePlaceholderStyle,
    declareWarningStyle: mockDeclareWarningStyle,
    declareGraphSizeTransition: mockDeclareGraphSizeTransition,
}))

vi.mock('@/feature-tools/preview/preview_add_edge', () => ({
    previewAddEdge: mockPreviewAddEdge,
    previewAddEdgeGrowth: mockPreviewAddEdgeGrowth,
}))

/** 生长端点播放的入参、帧钩子与取消句柄。 */
interface PlaybackRecord {
    from: Point
    to: Point
    options: {
        durationMs: number
        easing: string
        onFrame: (position: Point) => void
        onDone?: () => void
    }
    cancel: ReturnType<typeof vi.fn>
}

const playbacks: PlaybackRecord[] = []

function lastPlayback(): PlaybackRecord {
    return playbacks.at(-1)!
}

/** 由命中构造观测；渲染坐标与模型坐标同值。 */
function observe(hit: Hit, position: Point = { x: 0, y: 0 }): EventRuntimeData {
    return {
        pointer: {
            renderedPosition: position,
            modelPosition: position,
            hit,
            wheelDelta: 0,
        },
        key: { key: '', modifiers: '' },
    }
}

function clickNode(handler: ReturnType<typeof createAddEdgeTool>, nodeId: string): void | Promise<void> {
    return handler.selectEndpointAtPointer(observe({ kind: 'node', id: nodeId }))
}

function hoverNode(handler: ReturnType<typeof createAddEdgeTool>, nodeId: string): void {
    handler.previewTarget(observe({ kind: 'node', id: nodeId }))
}

function hoverEdge(handler: ReturnType<typeof createAddEdgeTool>, _edgeId: string): void {
    handler.clearHoverPreview()
}

function hoverNone(handler: ReturnType<typeof createAddEdgeTool>): void {
    handler.clearHoverPreview()
}

beforeEach(async () => {
    resetGraphStoreForTests()
    await medium.resetMediumForTests()
    const golden = await createGoldenTestGraphV2()
    await commitGraphs({ upserts: [golden], deletes: [] })
    // loadGraphToView 不再负责注册——先全量注册所有持久化图
    await useLifecycle().registerAllGraphs()
    const store = useGraphStore()
    await store.loadGraphToView(golden.id)

    vi.clearAllMocks()
    playbacks.length = 0

    mockPlayNodeMotion.mockImplementation((from: Point, to: Point, options: PlaybackRecord['options']) => {
        const cancel = vi.fn()
        playbacks.push({ from, to, options, cancel })
        return { retarget: vi.fn(), cancel }
    })

    mockPreviewAddEdge.mockImplementation(() => ({
        previewGraph: useGraphStore().graphView,
        valid: true,
        sourceCollides: false,
        targetCollides: false,
        edgeId: 'edge-preview',
    }))

    mockPreviewAddEdgeGrowth.mockImplementation(() => ({
        previewGraph: useGraphStore().graphView,
        valid: true,
        sourceCollides: false,
        targetCollides: false,
        endpointId: '__add-edge-preview-end',
        from: { x: 50, y: 200 },
        to: { x: 350, y: 500 },
    }))
})

describe('createAddEdgeTool 生命周期', () => {
    let handler: ReturnType<typeof createAddEdgeTool>

    beforeEach(() => {
        handler = createAddEdgeTool('real', 'directed')
        handler.activate()
    })

    test('激活后 isActive 为 true', () => {
        expect(handler.isActive).toBe(true)
    })

    test('首次单击节点记录 source 并声明已选起点', async () => {
        await clickNode(handler, 'node-g1')
        expect(mockDeclareSelectedStyle).toHaveBeenCalledWith('add-edge-source', ['node-g1'], 'source')
        expect(handler.cursorClass).toBe('cursor-cell')
    })

    test('cursorClass 变化', async () => {
        expect(handler.cursorClass).toBe('cursor-crosshair')
        await clickNode(handler, 'node-g1')
        expect(handler.cursorClass).toBe('cursor-cell')
    })

    test('deactivate 非预览态不冗余 sync，仅撤销声明与状态', async () => {
        await clickNode(handler, 'node-g1')
        handler.deactivate()

        expect(mockDeclareCandidateStyle).toHaveBeenCalledWith('add-edge-candidate', [], 'node')
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('add-edge-source', [], 'source')
        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-edge-growth', [], 'invisible', {
            motion: false,
        })
        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('add-edge-collision', [], 'node', { motion: false })
        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
        expect(handler.isActive).toBe(false)
    })

    test('deactivate 在预览态时切回真实图', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        handler.deactivate()

        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-edge-growth', [], 'invisible', {
            motion: false,
        })
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
        expect(handler.isActive).toBe(false)
    })

    test('deactivate 后可再次激活', () => {
        handler.deactivate()
        handler.activate()
        expect(handler.isActive).toBe(true)
    })
})

describe('两次点击添加边', () => {
    let handler: ReturnType<typeof createAddEdgeTool>

    beforeEach(() => {
        handler = createAddEdgeTool('real', 'directed')
        handler.activate()
    })

    test('两次单击节点添加边', async () => {
        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g6')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(5)
    })

    test('第二次点击前调用 previewAddEdge 做碰撞校验', async () => {
        await clickNode(handler, 'node-g1')
        const graphBefore = useGraphStore().graphView
        await clickNode(handler, 'node-g6')

        expect(mockPreviewAddEdge).toHaveBeenCalledWith(graphBefore, {
            sourceId: 'node-g1',
            targetId: 'node-g6',
            kind: 'real',
            direction: 'directed',
        })
    })

    test('添加成功后保留起点，可直接继续加边', async () => {
        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g6')

        const store1 = useGraphStore()
        expect(store1.graphView!.edges.length).toBe(5)
        expect(handler.cursorClass).toBe('cursor-cell')

        await clickNode(handler, 'node-g3')

        const store2 = useGraphStore()
        expect(store2.graphView!.edges.length).toBe(6)
        expect(store2.graphView!.edges.some((edge) => edge.source === 'node-g1' && edge.target === 'node-g3')).toBe(
            true,
        )
    })

    test('点击 source 自身被忽略（不创建自环）', async () => {
        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g1')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(4)
    })

    test('碰撞时点击被忽略且 source 保持可重试', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdge.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: true,
            sourceCollides: true,
            targetCollides: false,
        })
        await clickNode(handler, 'node-g6')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(4)
        expect(handler.cursorClass).toBe('cursor-cell')
        expect(mockDeclareSelectedStyle).not.toHaveBeenCalledWith('add-edge-source', [], 'source')
    })

    test('校验失败时点击被忽略', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdge.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: false,
            sourceCollides: false,
            targetCollides: false,
        })
        await clickNode(handler, 'node-g6')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(4)
        expect(handler.cursorClass).toBe('cursor-cell')
    })

    test('端点 kind 违规（虚节点接有向实边）被 gate 拦住（不提交、有 notification）', async () => {
        await clickNode(handler, 'node-g4')
        await clickNode(handler, 'node-g6')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(4)
        expect(handler.notification).not.toBeNull()
        expect(
            store.lastValidationResult?.issues.some((issue) => issue.code === 'VIRTUAL_NODE_EDGE_TYPE_INVALID'),
        ).toBe(true)
    })

    test('gate 拒绝时清除预览并保留 source 选中与错误消息', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        const playback = lastPlayback()

        // 绕过悬停直接点击不合法的虚节点目标，验证拒绝分支会回退成功态预览
        await clickNode(handler, 'node-g4')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(4)
        expect(handler.notification).not.toBeNull()
        expect(handler.notification!.message).toContain('虚节点')
        expect(playback.cancel).toHaveBeenCalled()
        expect(mockDeclarePlaceholderStyle).toHaveBeenLastCalledWith('add-edge-growth', [], 'invisible', {
            motion: false,
        })
        expect(mockSyncFromGraphData).toHaveBeenLastCalledWith(store.graphView)
        expect(handler.cursorClass).toBe('cursor-cell')

        // 起点仍可重试：合法目标继续加边
        await clickNode(handler, 'node-g6')
        expect(useGraphStore().graphView!.edges.length).toBe(5)
    })
})

describe('hover 预览', () => {
    let handler: ReturnType<typeof createAddEdgeTool>

    beforeEach(() => {
        handler = createAddEdgeTool('real', 'directed')
        handler.activate()
    })

    test('source 未选中时 hover 只声明候选，不产生预览', () => {
        hoverNode(handler, 'node-g6')

        expect(mockDeclareCandidateStyle).toHaveBeenCalledWith('add-edge-candidate', ['node-g6'], 'node')
        expect(mockPreviewAddEdgeGrowth).not.toHaveBeenCalled()
        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
    })

    test('hover 自身不产生预览', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g1')

        expect(mockPreviewAddEdgeGrowth).not.toHaveBeenCalled()
    })

    test('hover 到目标节点切换预览图', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
    })

    test('hover 时先声明尺寸过渡，再同步预览图', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockDeclareGraphSizeTransition).toHaveBeenCalledWith('add-edge-size', useGraphStore().graphView)
        expect(mockDeclareGraphSizeTransition.mock.invocationCallOrder[0]!).toBeLessThan(
            mockSyncFromGraphData.mock.invocationCallOrder[0]!,
        )
    })

    test('hover 后 previewAddEdgeGrowth 以正确 kind/direction 调用', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockPreviewAddEdgeGrowth).toHaveBeenCalledWith(useGraphStore().graphView, {
            sourceId: 'node-g1',
            targetId: 'node-g6',
            kind: 'real',
            direction: 'directed',
        })
    })

    test('hover 目标时声明隐藏生长端点并经播放接口驱动端点位置', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith(
            'add-edge-growth',
            ['__add-edge-preview-end'],
            'invisible',
            { motion: false },
        )
        expect(mockSetNodePosition).toHaveBeenCalledWith('__add-edge-preview-end', { x: 50, y: 200 })

        const playback = lastPlayback()
        expect(playback.from).toEqual({ x: 50, y: 200 })
        expect(playback.to).toEqual({ x: 350, y: 500 })
        expect(playback.options).toMatchObject({ easing: 'ease-out', durationMs: expect.any(Number) })

        playback.options.onFrame({ x: 200, y: 300 })
        expect(mockSetNodePosition).toHaveBeenLastCalledWith('__add-edge-preview-end', { x: 200, y: 300 })
    })

    test('同一目标重复悬停不重启播放', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        hoverNode(handler, 'node-g6')

        expect(mockPreviewAddEdgeGrowth).toHaveBeenCalledTimes(1)
        expect(mockPlayNodeMotion).toHaveBeenCalledTimes(1)
    })

    test('切换到另一目标时取消上一段生长播放', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        const firstPlayback = lastPlayback()

        hoverNode(handler, 'node-g3')

        expect(firstPlayback.cancel).toHaveBeenCalled()
        expect(mockPlayNodeMotion).toHaveBeenCalledTimes(2)
    })

    test('source 碰撞时警示声明含 source', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdgeGrowth.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: true,
            sourceCollides: true,
            targetCollides: false,
            endpointId: null,
            from: null,
            to: null,
        })
        hoverNode(handler, 'node-g6')

        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('add-edge-collision', ['node-g1'], 'node', {
            motion: false,
        })
    })

    test('target 碰撞时警示声明含 target', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdgeGrowth.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: true,
            sourceCollides: false,
            targetCollides: true,
            endpointId: null,
            from: null,
            to: null,
        })
        hoverNode(handler, 'node-g6')

        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('add-edge-collision', ['node-g6'], 'node', {
            motion: false,
        })
    })

    test('valid=false 时不切换预览图', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdgeGrowth.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: false,
            sourceCollides: false,
            targetCollides: false,
            endpointId: null,
            from: null,
            to: null,
        })
        hoverNode(handler, 'node-g6')

        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
    })

    test('hover 离开到空白切回真实图并保持 source 高亮', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        hoverNone(handler)

        expect(lastPlayback().cancel).toHaveBeenCalled()
        expect(mockDeclareGraphSizeTransition).toHaveBeenCalledWith('add-edge-size', useGraphStore().graphView)
        expect(mockSyncFromGraphData).toHaveBeenLastCalledWith(useGraphStore().graphView)
        expect(mockDeclarePlaceholderStyle).toHaveBeenLastCalledWith('add-edge-growth', [], 'invisible', {
            motion: false,
        })
        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('add-edge-collision', [], 'node', { motion: false })
    })

    test('hover 到边清空预览', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        hoverEdge(handler, 'edge-g12')

        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('add-edge-collision', [], 'node', { motion: false })
    })

    test('hover 到语义不合法目标不生成预览并清掉旧预览', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        const playback = lastPlayback()
        const growthCallsBefore = mockPreviewAddEdgeGrowth.mock.calls.length

        hoverNode(handler, 'node-g4')

        expect(mockPreviewAddEdgeGrowth).toHaveBeenCalledTimes(growthCallsBefore)
        expect(playback.cancel).toHaveBeenCalled()
        expect(mockDeclarePlaceholderStyle).toHaveBeenLastCalledWith('add-edge-growth', [], 'invisible', {
            motion: false,
        })
        expect(mockSyncFromGraphData).toHaveBeenLastCalledWith(useGraphStore().graphView)
    })

    test('语义不合法目标首次悬停也不调用预览管线', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g4')

        expect(mockPreviewAddEdgeGrowth).not.toHaveBeenCalled()
        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
    })
})

describe('四种变体', () => {
    const variants = [
        ['real', 'directed', 'add-real-directed-edge'],
        ['real', 'undirected', 'add-real-undirected-edge'],
        ['virtual', 'directed', 'add-virtual-directed-edge'],
        ['virtual', 'undirected', 'add-virtual-undirected-edge'],
    ] as const

    test.each(variants)('%s-%s 的 id 正确且两次点击可加边', async (kind, direction, expectedId) => {
        const h = createAddEdgeTool(kind, direction)
        expect(h.id).toBe(expectedId)
        h.activate()

        await clickNode(h, 'node-g1')
        const graphBefore = useGraphStore().graphView
        await clickNode(h, 'node-g6')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(5)
        expect(mockPreviewAddEdge).toHaveBeenCalledWith(graphBefore, {
            sourceId: 'node-g1',
            targetId: 'node-g6',
            kind,
            direction,
        })
    })
})

describe('useAddEdgeTool 单例缓存', () => {
    test('同参数两次调用返回同一对象', () => {
        expect(useAddEdgeTool('real', 'directed')).toBe(useAddEdgeTool('real', 'directed'))
    })

    test('不同参数返回不同对象', () => {
        expect(useAddEdgeTool('real', 'directed')).not.toBe(useAddEdgeTool('real', 'undirected'))
        expect(useAddEdgeTool('real', 'directed')).not.toBe(useAddEdgeTool('virtual', 'directed'))
    })
})
