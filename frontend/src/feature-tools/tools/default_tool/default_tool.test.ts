/**
 * 默认工具（createDefaultTool）的浮空窗反馈测试。
 *
 * @remarks
 * 锚定画布反馈入口以假实现替换，只断言调用条件与选项；图数据读写走真实 store 与金牌图夹具。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { createDefaultTool } from './default_tool'

import type { NodeId } from '@my-project/graph-engine'

const { mockPresentCanvasFeedback } = vi.hoisted(() => ({
    mockPresentCanvasFeedback: vi.fn(),
}))

vi.mock('@/feature-tools/ui/binding-ui/feedback/canvas_feedback', () => ({
    presentCanvasFeedback: mockPresentCanvasFeedback,
}))

function openNode(id: string): void {
    const node = useGraphStore().graphView!.nodes.find((n) => n.id === id)!
    useFloatingWindow().open(node)
}

function openEdge(id: string): void {
    const edge = useGraphStore().graphView!.edges.find((e) => e.id === id)!
    useFloatingWindow().open(edge)
}

beforeEach(async () => {
    resetGraphStoreForTests()
    await medium.resetMediumForTests()
    const golden = await createGoldenTestGraphV2()
    await commitGraphs({ upserts: [golden], deletes: [] })
    await useLifecycle().registerAllGraphs()
    const store = useGraphStore()
    await store.loadGraphToView(golden.id)

    useFloatingWindow().close()
    mockPresentCanvasFeedback.mockClear()
})

afterAll(async () => {
    await medium.resetMediumForTests()
})

describe('createDefaultTool 浮空窗反馈', () => {
    let tool: ReturnType<typeof createDefaultTool>

    beforeEach(() => {
        tool = createDefaultTool()
        tool.activate()
    })

    test('编辑节点提交成功：关闭浮空窗并提示 Saved', async () => {
        openNode('node-g1')

        const result = await tool.onConfirmFloatingWindowEdit('新标签', '')

        expect(result).toBe(true)
        expect(mockPresentCanvasFeedback).toHaveBeenCalledTimes(1)
        expect(mockPresentCanvasFeedback).toHaveBeenCalledWith('Saved', '#0EA5E9', {
            floatUpPx: 25,
            floatUpMs: 600,
            holdMs: 1200,
            fadeMs: 400,
            offsetPx: 18,
            fontSizePx: 14,
        })
        expect(useFloatingWindow().floatingData.value).toBeNull()
        expect(useGraphStore().graphView!.nodes.find((n) => n.id === 'node-g1')!.label).toBe('新标签')
    })

    test('编辑边提交成功：关闭浮空窗并提示 Saved', async () => {
        openEdge('edge-g12')

        const result = await tool.onConfirmFloatingWindowEdit('新边标签', '')

        expect(result).toBe(true)
        expect(mockPresentCanvasFeedback).toHaveBeenCalledTimes(1)
        expect(mockPresentCanvasFeedback).toHaveBeenCalledWith('Saved', '#0EA5E9', {
            floatUpPx: 25,
            floatUpMs: 600,
            holdMs: 1200,
            fadeMs: 400,
            offsetPx: 18,
            fontSizePx: 14,
        })
        expect(useFloatingWindow().floatingData.value).toBeNull()
        expect(useGraphStore().graphView!.edges.find((e) => e.id === 'edge-g12')!.label).toBe('新边标签')
    })

    test('校验失败：返回 false、保留浮空窗且不提示', async () => {
        const missingNode = {
            ...useGraphStore().graphView!.nodes[0]!,
            id: 'node-missing' as NodeId,
        }
        useFloatingWindow().open(missingNode)

        const result = await tool.onConfirmFloatingWindowEdit('新标签', '')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
        expect(useFloatingWindow().floatingData.value).not.toBeNull()
    })

    test('无浮空窗数据：返回 false 且不提示', async () => {
        const result = await tool.onConfirmFloatingWindowEdit('新标签', '')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
    })

    test('取消编辑：关闭浮空窗并提示 Canceled', () => {
        openEdge('edge-g12')

        tool.onCancelFloatingWindowEdit()

        expect(useFloatingWindow().floatingData.value).toBeNull()
        expect(mockPresentCanvasFeedback).toHaveBeenCalledTimes(1)
        expect(mockPresentCanvasFeedback).toHaveBeenCalledWith('Canceled', undefined, {
            floatUpPx: 25,
            floatUpMs: 600,
            holdMs: 1200,
            fadeMs: 400,
            offsetPx: 18,
            fontSizePx: 14,
        })
    })
})
