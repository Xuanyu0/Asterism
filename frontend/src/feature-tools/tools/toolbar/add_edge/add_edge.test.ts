/**
 * 添加边工具（createAddEdgeTool）的命令与行为测试。
 *
 * @remarks
 * 绑定表已归入族级 config，工具只暴露命令；测试直接构造观测传给命令并断言其行为。
 * 悬停命中在工具内部收窄，故节点悬停传节点观测，其余走清空预览命令。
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
    mockSetOwnerClasses,
    mockClearAllPreviews,
    mockAnimateNodePosition,
    mockStopNodeAnimation,
    mockAnimateElementStyle,
} = vi.hoisted(() => ({
    mockPreviewAddEdge: vi.fn(),
    mockPreviewAddEdgeGrowth: vi.fn(),
    mockSyncFromGraphData: vi.fn(),
    mockSetOwnerClasses: vi.fn(),
    mockClearAllPreviews: vi.fn(),
    mockAnimateNodePosition: vi.fn(),
    mockStopNodeAnimation: vi.fn(),
    mockAnimateElementStyle: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: mockSyncFromGraphData,
        setOwnerClasses: mockSetOwnerClasses,
        clearAllPreviews: mockClearAllPreviews,
        animateNodePosition: mockAnimateNodePosition,
        stopNodeAnimation: mockStopNodeAnimation,
        animateElementStyle: mockAnimateElementStyle,
    }),
}))

vi.mock('@/feature-tools/preview/preview_add_edge', () => ({
    previewAddEdge: mockPreviewAddEdge,
    previewAddEdgeGrowth: mockPreviewAddEdgeGrowth,
}))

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

    test('首次单击节点记录 source 并声明起点高亮', async () => {
        await clickNode(handler, 'node-g1')
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-edge', ['node-g1'], 'edge-source-target')
    })

    test('cursorClass 变化', async () => {
        expect(handler.cursorClass).toBe('cursor-crosshair')
        await clickNode(handler, 'node-g1')
        expect(handler.cursorClass).toBe('cursor-cell')
    })

    test('deactivate 非预览态不冗余 sync，仅清 class 与状态', async () => {
        await clickNode(handler, 'node-g1')
        handler.deactivate()

        expect(mockClearAllPreviews).toHaveBeenCalledWith('add-edge')
        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
        expect(handler.isActive).toBe(false)
    })

    test('deactivate 在预览态时切回真实图', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        handler.deactivate()

        expect(mockClearAllPreviews).toHaveBeenCalledWith('add-edge')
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

    test('添加成功后清空预览并复位 source', async () => {
        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g6')

        expect(mockClearAllPreviews).toHaveBeenCalledWith('add-edge')
        await clickNode(handler, 'node-g2')
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-edge', ['node-g2'], 'edge-source-target')
    })

    test('第二次可继续加边', async () => {
        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g6')
        const store1 = useGraphStore()
        expect(store1.graphView!.edges.length).toBe(5)

        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g3')
        const store2 = useGraphStore()
        expect(store2.graphView!.edges.length).toBe(6)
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
        expect(mockClearAllPreviews).not.toHaveBeenCalledWith('add-edge')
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
})

describe('hover 预览', () => {
    let handler: ReturnType<typeof createAddEdgeTool>

    beforeEach(() => {
        handler = createAddEdgeTool('real', 'directed')
        handler.activate()
    })

    test('source 未选中时 hover 不产生预览', () => {
        hoverNode(handler, 'node-g6')

        expect(mockPreviewAddEdgeGrowth).not.toHaveBeenCalled()
        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
    })

    test('hover 自身不产生预览', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g1')

        expect(mockPreviewAddEdgeGrowth).not.toHaveBeenCalled()
    })

    test('hover 到目标节点切换预览图并重施 source 高亮', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-edge', ['node-g1'], 'edge-source-target')
    })

    test('hover 时先声明尺寸过渡，再同步预览图', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockAnimateElementStyle).toHaveBeenCalled()
        expect(mockAnimateElementStyle.mock.invocationCallOrder[0]!).toBeLessThan(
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

    test('hover 目标时启动端点生长动画', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-edge', ['__add-edge-preview-end'], 'edge-preview-end')
        expect(mockAnimateNodePosition).toHaveBeenCalledWith(
            '__add-edge-preview-end',
            { x: 50, y: 200 },
            { x: 350, y: 500 },
            expect.any(Number),
        )
    })

    test('同一目标重复悬停不重启动画', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        hoverNode(handler, 'node-g6')

        expect(mockPreviewAddEdgeGrowth).toHaveBeenCalledTimes(1)
        expect(mockAnimateNodePosition).toHaveBeenCalledTimes(1)
    })

    test('source 碰撞时 preview-collision 集合含 source', async () => {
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

        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-edge', ['node-g1'], 'preview-collision')
    })

    test('target 碰撞时 preview-collision 集合含 target', async () => {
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

        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-edge', ['node-g6'], 'preview-collision')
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

        expect(mockStopNodeAnimation).toHaveBeenCalledWith('__add-edge-preview-end')
        expect(mockAnimateElementStyle).toHaveBeenCalled()
        expect(mockSyncFromGraphData).toHaveBeenLastCalledWith(useGraphStore().graphView)
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-edge', ['node-g1'], 'edge-source-target')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-edge', [], 'preview-collision')
    })

    test('hover 到边清空预览', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        hoverEdge(handler, 'edge-g12')

        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-edge', [], 'preview-collision')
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
