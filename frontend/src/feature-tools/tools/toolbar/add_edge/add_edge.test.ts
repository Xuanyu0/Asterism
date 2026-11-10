/**
 * 添加边工具（useAddEdgeTool）的绑定与行为测试。
 *
 * @remarks
 * 工具不再暴露事件转发口，悬停清空改由 hit=edge / none 的悬停绑定承担；
 * 测试按激活子工具组查表并执行绑定。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { useAddEdgeTool } from './add_edge'
import { matches } from '@/input/binding_match'
import { useInputState } from '@/input/input_state'

import type { Hit, InputEvent, Point } from '@/input/types'
import type { Tool } from '@/feature-tools/types'
import { TOP_TOOL } from '../../../types'

const { mockPreviewAddEdge, mockSyncFromGraphData, mockSetOwnerClasses, mockClearAllPreviews } = vi.hoisted(() => ({
    mockPreviewAddEdge: vi.fn(),
    mockSyncFromGraphData: vi.fn(),
    mockSetOwnerClasses: vi.fn(),
    mockClearAllPreviews: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: mockSyncFromGraphData,
        setOwnerClasses: mockSetOwnerClasses,
        clearAllPreviews: mockClearAllPreviews,
    }),
}))

vi.mock('@/feature-tools/preview/preview_engine', () => ({
    previewAddEdge: mockPreviewAddEdge,
}))

/** 按激活子工具组查表并执行第一条命中的绑定；同时把命中与位置写进输入状态。 */
function fire(
    handler: Tool,
    event: InputEvent,
    probe: { hit: Hit; targetId?: string; position?: Point },
): void | Promise<void> {
    useInputState().setPointerState(probe.position ?? { x: 0, y: 0 }, { hit: probe.hit, targetId: probe.targetId })
    const group = handler.bindings.get(handler.subTool() ?? TOP_TOOL) ?? []
    return group.find((binding) => matches(binding.when, event))?.run(event)
}

function clickNode(handler: Tool, nodeId: string): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', key: 'left', form: 'click', hit: 'node', modifiers: '' },
        { hit: 'node', targetId: nodeId },
    )
}

function hoverNode(handler: Tool, nodeId: string): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', form: 'hover', hit: 'node', id: nodeId, modifiers: '' },
        { hit: 'node', targetId: nodeId },
    )
}

function hoverEdge(handler: Tool, edgeId: string): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', form: 'hover', hit: 'edge', id: edgeId, modifiers: '' },
        { hit: 'edge', targetId: edgeId },
    )
}

function hoverNone(handler: Tool): void | Promise<void> {
    return fire(handler, { device: 'pointer', form: 'hover', hit: 'none', modifiers: '' }, { hit: 'none' })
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

    useInputState().clearModifiers()
    useInputState().resetHit()
    vi.clearAllMocks()

    mockPreviewAddEdge.mockImplementation(() => ({
        previewGraph: useGraphStore().graphView,
        valid: true,
        sourceCollides: false,
        targetCollides: false,
    }))
})

describe('useAddEdgeTool 绑定', () => {
    test('bindings 只有 null 一组，声明单击节点与三条悬停绑定', () => {
        const handler = useAddEdgeTool('real', 'directed')

        expect([...handler.bindings.keys()]).toEqual([TOP_TOOL])
        expect(handler.subTool()).toBeNull()
        const group = handler.bindings.get(TOP_TOOL)!
        expect(group).toHaveLength(4)
        expect(group.map((binding) => binding.when)).toEqual([
            { device: 'pointer', key: 'left', form: 'click', hit: 'node', modifiers: '' },
            { device: 'pointer', form: 'hover', hit: 'node', modifiers: '*' },
            { device: 'pointer', form: 'hover', hit: 'edge', modifiers: '*' },
            { device: 'pointer', form: 'hover', hit: 'none', modifiers: '*' },
        ])
    })
})

describe('useAddEdgeTool 生命周期', () => {
    let handler: ReturnType<typeof useAddEdgeTool>

    beforeEach(() => {
        handler = useAddEdgeTool('real', 'directed')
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
    let handler: ReturnType<typeof useAddEdgeTool>

    beforeEach(() => {
        handler = useAddEdgeTool('real', 'directed')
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
    let handler: ReturnType<typeof useAddEdgeTool>

    beforeEach(() => {
        handler = useAddEdgeTool('real', 'directed')
        handler.activate()
    })

    test('source 未选中时 hover 不产生预览', () => {
        hoverNode(handler, 'node-g6')

        expect(mockPreviewAddEdge).not.toHaveBeenCalled()
        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
    })

    test('hover 自身不产生预览', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g1')

        expect(mockPreviewAddEdge).not.toHaveBeenCalled()
    })

    test('hover 到目标节点切换预览图并重施 source 高亮', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-edge', ['node-g1'], 'edge-source-target')
    })

    test('hover 后 previewAddEdge 以正确 kind/direction 调用', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')

        expect(mockPreviewAddEdge).toHaveBeenCalledWith(useGraphStore().graphView, {
            sourceId: 'node-g1',
            targetId: 'node-g6',
            kind: 'real',
            direction: 'directed',
        })
    })

    test('source 碰撞时 preview-collision 集合含 source', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdge.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: true,
            sourceCollides: true,
            targetCollides: false,
        })
        hoverNode(handler, 'node-g6')

        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-edge', ['node-g1'], 'preview-collision')
    })

    test('target 碰撞时 preview-collision 集合含 target', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdge.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: true,
            sourceCollides: false,
            targetCollides: true,
        })
        hoverNode(handler, 'node-g6')

        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-edge', ['node-g6'], 'preview-collision')
    })

    test('valid=false 时不切换预览图', async () => {
        await clickNode(handler, 'node-g1')
        mockPreviewAddEdge.mockReturnValue({
            previewGraph: useGraphStore().graphView,
            valid: false,
            sourceCollides: false,
            targetCollides: false,
        })
        hoverNode(handler, 'node-g6')

        expect(mockSyncFromGraphData).not.toHaveBeenCalled()
    })

    test('hover 离开到空白切回真实图并保持 source 高亮', async () => {
        await clickNode(handler, 'node-g1')
        hoverNode(handler, 'node-g6')
        hoverNone(handler)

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
        ['real', 'directed', 'add-real-directed'],
        ['real', 'undirected', 'add-real-undirected'],
        ['virtual', 'directed', 'add-virtual-directed'],
        ['virtual', 'undirected', 'add-virtual-undirected'],
    ] as const

    test.each(variants)('%s-%s 的 id 正确且两次点击可加边', async (kind, direction, expectedId) => {
        const h = useAddEdgeTool(kind, direction)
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
