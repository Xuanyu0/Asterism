/**
 * 添加节点工具（useAddNodeTool）的绑定与行为测试。
 *
 * @remarks
 * 工具不再暴露事件转发口，光标跟手改走移动绑定 + toModelPosition；
 * 测试按激活子工具组查表并执行绑定。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { useAddNodeTool } from './add_node'
import { matches } from '@/input/binding_match'
import { useInputState } from '@/input/input_state'

import type { NodeId } from '@my-project/graph-engine'
import type { Hit, InputEvent, Point } from '@/input/types'
import type { Tool } from '@/feature-tools/types'
import { TOP_TOOL } from '../../../types'

const { mockPreviewAddNode, mockSyncFromGraphData, mockSetOwnerClasses, mockClearAllPreviews, mockToModelPosition } =
    vi.hoisted(() => ({
        mockPreviewAddNode: vi.fn(),
        mockSyncFromGraphData: vi.fn(),
        mockSetOwnerClasses: vi.fn(),
        mockClearAllPreviews: vi.fn(),
        mockToModelPosition: vi.fn((position: Point) => position),
    }))

// Cytoscape 需要 Canvas API，jsdom 不支持。唯一需要 mock 的边界。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: mockSyncFromGraphData,
        setOwnerClasses: mockSetOwnerClasses,
        clearAllPreviews: mockClearAllPreviews,
        toModelPosition: mockToModelPosition,
    }),
}))

vi.mock('@/feature-tools/preview/preview_engine', () => ({
    previewAddNode: mockPreviewAddNode,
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

function clickBlank(handler: Tool, position: Point): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', key: 'left', form: 'click', hit: 'none', modifiers: '' },
        { hit: 'none', position },
    )
}

function move(handler: Tool, position: Point): void | Promise<void> {
    return fire(handler, { device: 'pointer', form: 'move', modifiers: '' }, { hit: 'none', position })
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
    mockToModelPosition.mockImplementation((position: Point) => position)

    // 默认预览结果：有效、无碰撞
    mockPreviewAddNode.mockImplementation(() => ({
        previewGraph: useGraphStore().graphView,
        valid: true,
        collides: false,
        nodeId: 'preview-node-1' as NodeId,
    }))
})

describe('useAddNodeTool 绑定', () => {
    test('bindings 只有 null 一组，声明空白单击与移动两条绑定', () => {
        const handler = useAddNodeTool('real')

        expect([...handler.bindings.keys()]).toEqual([TOP_TOOL])
        expect(handler.subTool()).toBeNull()
        const group = handler.bindings.get(TOP_TOOL)!
        expect(group).toHaveLength(2)
        expect(group[0]!.when).toMatchObject({
            device: 'pointer',
            key: 'left',
            form: 'click',
            hit: 'none',
            modifiers: '',
        })
        expect(group[1]!.when).toMatchObject({ device: 'pointer', form: 'move', modifiers: '*' })
    })
})

describe('useAddNodeTool 行为', () => {
    let handler: ReturnType<typeof useAddNodeTool>

    beforeEach(() => {
        handler = useAddNodeTool('real')
        handler.activate()
    })

    test('激活后 isActive 为 true', () => {
        expect(handler.isActive).toBe(true)
    })

    test('空白单击创建 DraftNode（含预览节点 nodeId，供浮空窗锚定）', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        expect(handler.draftNode).not.toBeNull()
        expect(handler.draftNode!.nodeId).toBe('preview-node-1')
        expect(handler.draftNode!.x).toBe(100)
        expect(handler.draftNode!.y).toBe(200)
        expect(handler.draftNode!.kind).toBe('real')
    })

    test('onConfirmFloatingWindowEdit 提交节点到 store', async () => {
        // 使用远离所有已有节点的位置以避免碰撞
        await clickBlank(handler, { x: 999, y: 999 })
        await handler.onConfirmFloatingWindowEdit!('测试标签', '摘要')

        const store = useGraphStore()
        expect(store.graphView!.nodes.length).toBe(7)
    })

    test('空 label 提交由工具 gate 拦住（EMPTY_LABEL：不提交、draft 保留、有 notification）', async () => {
        await clickBlank(handler, { x: 999, y: 999 })
        await handler.onConfirmFloatingWindowEdit!('', '摘要')

        const store = useGraphStore()
        expect(store.graphView!.nodes.length).toBe(6)
        expect(handler.draftNode).not.toBeNull()
        expect(handler.notification).not.toBeNull()
        expect(handler.notification!.message).toContain('标签')
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'EMPTY_LABEL')).toBe(true)
    })

    test('deactivate 清除草稿、清预览并切回真实图', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        handler.deactivate()
        expect(handler.draftNode).toBeNull()
        expect(handler.isActive).toBe(false)
        expect(mockClearAllPreviews).toHaveBeenCalledWith('add-node')
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
    })

    test('onCancelFloatingWindowEdit 清除草稿并清理预览', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        handler.onCancelFloatingWindowEdit!()
        expect(handler.draftNode).toBeNull()
        expect(mockClearAllPreviews).toHaveBeenCalledWith('add-node')
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
    })
})

describe('useAddNodeTool 实时预览', () => {
    let handler: ReturnType<typeof useAddNodeTool>

    beforeEach(() => {
        handler = useAddNodeTool('real')
        handler.activate()
    })

    test('光标移动 → syncFromGraphData 收到预览图并声明 add-node-preview 集合', () => {
        move(handler, { x: 100, y: 200 })

        expect(mockSyncFromGraphData).toHaveBeenCalledTimes(1)
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-node', ['preview-node-1'], 'add-node-preview')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-node', [], 'preview-collision')
    })

    test('碰撞 → preview-collision 集合含预览节点', () => {
        mockPreviewAddNode.mockImplementation(() => ({
            previewGraph: useGraphStore().graphView,
            valid: true,
            collides: true,
            nodeId: 'preview-node-1' as NodeId,
        }))

        move(handler, { x: 50, y: 200 })

        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-node', ['preview-node-1'], 'add-node-preview')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('add-node', ['preview-node-1'], 'preview-collision')
    })

    test('空白单击定格预览节点在点击位置并创建草稿，不清理预览', async () => {
        move(handler, { x: 100, y: 200 })
        await clickBlank(handler, { x: 100, y: 200 })

        expect(mockPreviewAddNode).toHaveBeenCalled()
        expect(mockSetOwnerClasses).toHaveBeenCalledWith('add-node', ['preview-node-1'], 'add-node-preview')
        expect(mockClearAllPreviews).not.toHaveBeenCalled()
        expect(handler.draftNode).not.toBeNull()
    })

    test('点击碰撞位置 → 直接报错拒绝，不创建草稿', async () => {
        mockPreviewAddNode.mockImplementation(() => ({
            previewGraph: useGraphStore().graphView,
            valid: true,
            collides: true,
            nodeId: 'preview-node-1' as NodeId,
        }))

        await clickBlank(handler, { x: 50, y: 200 })

        expect(handler.draftNode).toBeNull()
        expect(handler.notification).not.toBeNull()
        expect(handler.notification!.message).toContain('碰撞')
    })

    test('草稿打开后光标移动不再触发预览', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        const previewCallsBefore = mockPreviewAddNode.mock.calls.length
        const syncCallsBefore = mockSyncFromGraphData.mock.calls.length

        move(handler, { x: 300, y: 300 })

        expect(mockPreviewAddNode).toHaveBeenCalledTimes(previewCallsBefore)
        expect(mockSyncFromGraphData).toHaveBeenCalledTimes(syncCallsBefore)
    })
})
