/**
 * 添加节点工具（createAddNodeTool）的命令与行为测试。
 *
 * @remarks
 * 绑定表已归入族级 config，工具只暴露命令；测试直接构造观测传给命令并断言其行为。
 * 渲染坐标与模型坐标同值（换算按恒等处理），不再铺垫输入状态或 mock 坐标换算。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { createAddNodeTool, useAddNodeTool } from './add_node'

import type { NodeId, ValidationResult } from '@my-project/graph-engine'
import type { Point, EventRuntimeData } from '@/input/types'

const { mockPreviewAddNode, mockSyncFromGraphData, mockDeclarePlaceholderStyle, mockDeclareWarningStyle } = vi.hoisted(
    () => ({
        mockPreviewAddNode: vi.fn(),
        mockSyncFromGraphData: vi.fn(),
        mockDeclarePlaceholderStyle: vi.fn(),
        mockDeclareWarningStyle: vi.fn(),
    }),
)

// Cytoscape 需要 Canvas API，jsdom 不支持。唯一需要 mock 的边界。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: mockSyncFromGraphData,
    }),
}))

// 工具测试只关心语义声明：占位与警示交给效果层，属性值不在本层断言。
vi.mock('@/feature-tools/capabilities/visual-effect/declare_styles', () => ({
    declarePlaceholderStyle: mockDeclarePlaceholderStyle,
    declareWarningStyle: mockDeclareWarningStyle,
}))

vi.mock('@/feature-tools/preview/preview_add_node', () => ({
    previewAddNode: mockPreviewAddNode,
}))

/** 由位置构造观测；未识别命中，渲染坐标与模型坐标同值。 */
function observe(position: Point): EventRuntimeData {
    return {
        pointer: {
            renderedPosition: position,
            modelPosition: position,
            hit: { kind: 'unknown' },
            wheelDelta: 0,
        },
        key: { key: '', modifiers: '' },
    }
}

function clickBlank(handler: ReturnType<typeof createAddNodeTool>, position: Point): void {
    handler.freezeDraftAtPointer(observe(position))
}

function move(handler: ReturnType<typeof createAddNodeTool>, position: Point): void {
    handler.previewDraftAtPointer(observe(position))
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

    // 默认预览结果：有效、无碰撞
    mockPreviewAddNode.mockImplementation(() => ({
        previewGraph: useGraphStore().graphView,
        valid: true,
        collides: false,
        nodeId: 'preview-node-1' as NodeId,
    }))
})

describe('createAddNodeTool 行为', () => {
    let handler: ReturnType<typeof createAddNodeTool>

    beforeEach(() => {
        handler = createAddNodeTool('real')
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
        expect(handler.draftNode).toBeNull()
    })

    test.each([
        ['空 label', ''],
        ['纯空白 label', '   '],
    ])('%s 提交成功（创建与编辑一致允许空节点标签）', async (_name, label) => {
        await clickBlank(handler, { x: 999, y: 999 })
        await handler.onConfirmFloatingWindowEdit!(label, '摘要')

        const store = useGraphStore()
        expect(store.graphView!.nodes.length).toBe(7)
        expect(store.graphView!.nodes.at(-1)!.label).toBe('')
        expect(handler.draftNode).toBeNull()
        expect(handler.notification).toBeNull()
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'EMPTY_LABEL') ?? false).toBe(false)
    })

    test('deactivate 清除草稿、撤销视觉声明并切回真实图', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        handler.deactivate()
        expect(handler.draftNode).toBeNull()
        expect(handler.isActive).toBe(false)
        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-node', [], 'translucent')
        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('add-node-collision', [], 'node', { motion: false })
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
    })

    test('onCancelFloatingWindowEdit 清除草稿并撤销视觉声明', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        handler.onCancelFloatingWindowEdit!()
        expect(handler.draftNode).toBeNull()
        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-node', [], 'translucent')
        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('add-node-collision', [], 'node', { motion: false })
        expect(mockSyncFromGraphData).toHaveBeenCalledWith(useGraphStore().graphView)
    })
})

describe('createAddNodeTool 实时预览', () => {
    let handler: ReturnType<typeof createAddNodeTool>

    beforeEach(() => {
        handler = createAddNodeTool('real')
        handler.activate()
    })

    test('光标移动 → syncFromGraphData 收到预览图并声明占位', () => {
        move(handler, { x: 100, y: 200 })

        expect(mockSyncFromGraphData).toHaveBeenCalledTimes(1)
        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-node', ['preview-node-1'], 'translucent', {
            motion: false,
        })
        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('add-node-collision', [], 'node', { motion: false })
    })

    test('碰撞 → 警示声明含预览节点', () => {
        mockPreviewAddNode.mockImplementation(() => ({
            previewGraph: useGraphStore().graphView,
            valid: true,
            collides: true,
            nodeId: 'preview-node-1' as NodeId,
        }))

        move(handler, { x: 50, y: 200 })

        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-node', ['preview-node-1'], 'translucent', {
            motion: false,
        })
        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('add-node-collision', ['preview-node-1'], 'node', {
            motion: false,
        })
    })

    test('空白单击定格预览节点在点击位置并创建草稿，不撤销声明', async () => {
        move(handler, { x: 100, y: 200 })
        await clickBlank(handler, { x: 100, y: 200 })

        expect(mockPreviewAddNode).toHaveBeenCalled()
        expect(mockDeclarePlaceholderStyle).toHaveBeenCalledWith('add-node', ['preview-node-1'], 'translucent', {
            motion: false,
        })
        expect(mockDeclarePlaceholderStyle).not.toHaveBeenCalledWith('add-node', [], 'translucent')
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

    test('草稿存在时再次点击空白：保留标签文本并在新位置重放预览节点', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        handler.updateDraftNode({ label: 'kept?', summary: 'kept-summary' })
        mockPreviewAddNode.mockImplementationOnce(() => ({
            previewGraph: useGraphStore().graphView,
            valid: true,
            collides: false,
            nodeId: 'preview-node-2' as NodeId,
        }))
        const previewCallsBefore = mockPreviewAddNode.mock.calls.length

        await clickBlank(handler, { x: 900, y: 520 })

        expect(mockPreviewAddNode).toHaveBeenCalledTimes(previewCallsBefore + 1)
        expect(handler.draftNode).toMatchObject({
            nodeId: 'preview-node-2',
            x: 900,
            y: 520,
            label: 'kept?',
            summary: 'kept-summary',
        })
        expect(mockSyncFromGraphData).toHaveBeenLastCalledWith(useGraphStore().graphView)
        expect(mockDeclarePlaceholderStyle).toHaveBeenLastCalledWith(
            'add-node',
            ['preview-node-2'],
            'translucent',
            { motion: false },
        )
    })

    test('草稿存在时点击碰撞位置：不覆盖原草稿并提示碰撞', async () => {
        await clickBlank(handler, { x: 100, y: 200 })
        handler.updateDraftNode({ label: 'kept?' })
        mockPreviewAddNode.mockImplementation(() => ({
            previewGraph: useGraphStore().graphView,
            valid: true,
            collides: true,
            nodeId: 'preview-node-collision' as NodeId,
        }))
        const syncCallsBefore = mockSyncFromGraphData.mock.calls.length

        await clickBlank(handler, { x: 50, y: 200 })

        expect(handler.draftNode).toMatchObject({ x: 100, y: 200, label: 'kept?' })
        expect(handler.notification?.message).toContain('碰撞')
        expect(mockSyncFromGraphData).toHaveBeenCalledTimes(syncCallsBefore)
    })
})

describe('createAddNodeTool 异步保存草稿身份', () => {
    let handler: ReturnType<typeof createAddNodeTool>

    beforeEach(() => {
        handler = createAddNodeTool('real')
        handler.activate()
    })

    test('保存成功只清发起时的草稿，期间取消并新建的草稿保留', async () => {
        const operations = useGraphOperation()
        let resolveCommit!: (value: ValidationResult) => void
        const commitSpy = vi.spyOn(operations, 'commitToCurrentGraph').mockReturnValue(
            new Promise<ValidationResult>((resolve) => {
                resolveCommit = resolve
            }),
        )

        try {
            await clickBlank(handler, { x: 999, y: 999 })
            const saving = handler.onConfirmFloatingWindowEdit!('first', '')
            expect(commitSpy).toHaveBeenCalledTimes(1)

            handler.onCancelFloatingWindowEdit()
            await clickBlank(handler, { x: 1400, y: 1400 })
            handler.updateDraftNode({ label: 'second' })

            resolveCommit({ valid: true, issues: [] })
            await saving

            expect(handler.draftNode).toMatchObject({ x: 1400, y: 1400, label: 'second' })
        } finally {
            commitSpy.mockRestore()
        }
    })

    test('保存在途时点击空白重新放置：标签保留且旧回执不清新位置草稿', async () => {
        const operations = useGraphOperation()
        let resolveCommit!: (value: ValidationResult) => void
        const commitSpy = vi.spyOn(operations, 'commitToCurrentGraph').mockReturnValue(
            new Promise<ValidationResult>((resolve) => {
                resolveCommit = resolve
            }),
        )

        try {
            await clickBlank(handler, { x: 999, y: 999 })
            handler.updateDraftNode({ label: 'first' })
            const saving = handler.onConfirmFloatingWindowEdit!('first', '')

            mockPreviewAddNode.mockImplementationOnce(() => ({
                previewGraph: useGraphStore().graphView,
                valid: true,
                collides: false,
                nodeId: 'preview-node-2' as NodeId,
            }))
            await clickBlank(handler, { x: 1400, y: 1400 })
            expect(handler.draftNode).toMatchObject({
                nodeId: 'preview-node-2',
                x: 1400,
                y: 1400,
                label: 'first',
            })

            resolveCommit({ valid: true, issues: [] })
            await saving

            expect(handler.draftNode).toMatchObject({ x: 1400, y: 1400, label: 'first' })
        } finally {
            commitSpy.mockRestore()
        }
    })

    test('保存期间停用并重新激活新建草稿，旧回执不清新草稿', async () => {
        const operations = useGraphOperation()
        let resolveCommit!: (value: ValidationResult) => void
        const commitSpy = vi.spyOn(operations, 'commitToCurrentGraph').mockReturnValue(
            new Promise<ValidationResult>((resolve) => {
                resolveCommit = resolve
            }),
        )

        try {
            await clickBlank(handler, { x: 999, y: 999 })
            const saving = handler.onConfirmFloatingWindowEdit!('first', '')

            handler.deactivate()
            handler.activate()
            await clickBlank(handler, { x: 1400, y: 1400 })
            handler.updateDraftNode({ label: 'second' })

            resolveCommit({ valid: true, issues: [] })
            await saving

            expect(handler.draftNode).toMatchObject({ x: 1400, y: 1400, label: 'second' })
        } finally {
            commitSpy.mockRestore()
        }
    })
})

describe('createAddNodeTool 复位一致性', () => {
    test('deactivate 后再次 activate 与新建实例一致：草稿清空', async () => {
        const handler = createAddNodeTool('real')
        handler.activate()
        await clickBlank(handler, { x: 100, y: 200 })
        expect(handler.draftNode).not.toBeNull()

        handler.deactivate()
        handler.activate()
        const fresh = createAddNodeTool('real')
        fresh.activate()

        expect(handler.draftNode).toBeNull()
        expect(fresh.draftNode).toBeNull()
        expect(handler.isActive).toBe(fresh.isActive)
        expect(handler.notification).toBeNull()
    })
})

describe('useAddNodeTool 单例缓存', () => {
    test('同参数两次调用返回同一对象', () => {
        expect(useAddNodeTool('real')).toBe(useAddNodeTool('real'))
    })

    test('不同参数返回不同对象', () => {
        expect(useAddNodeTool('real')).not.toBe(useAddNodeTool('virtual'))
    })
})
