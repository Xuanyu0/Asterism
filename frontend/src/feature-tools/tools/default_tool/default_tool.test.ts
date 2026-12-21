/**
 * 默认工具（createDefaultTool）的浮空窗反馈测试。
 *
 * @remarks
 * 锚定画布反馈入口以假实现替换，只断言调用条件与选项；图数据读写走真实 store 与金牌图夹具。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { assembleGraph, createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'
import { createDefaultTool } from './default_tool'

import type { GraphId, NodeId } from '@my-project/graph-engine'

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

    test('提交校验失败：返回 false、保留浮空窗且不提示', async () => {
        const store = useGraphStore()
        store.baseValidationResult = { valid: false, issues: [] }
        openNode('node-g1')

        const result = await tool.onConfirmFloatingWindowEdit('新标签', '')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
        expect(useFloatingWindow().floatingData.value).not.toBeNull()
        expect(store.graphView!.nodes.find((n) => n.id === 'node-g1')!.label).not.toBe('新标签')
    })

    test('同图内目标节点已消失：确认关闭浮空窗且不提交', async () => {
        openNode('node-g6')
        const store = useGraphStore()
        const deleteResult = await useGraphOperation().commitToCurrentGraph([
            { type: 'delete_node', nodeId: 'node-g6' as NodeId },
        ])
        expect(deleteResult.valid).toBe(true)
        expect(store.graphView!.nodes.some((n) => n.id === 'node-g6')).toBe(false)
        const logCountBefore = store.operationLog.entries.length
        mockPresentCanvasFeedback.mockClear()

        const result = await tool.onConfirmFloatingWindowEdit('新标签', '')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
        expect(useFloatingWindow().floatingData.value).toBeNull()
        expect(store.graphView!.nodes.some((n) => n.id === 'node-g6')).toBe(false)
        expect(store.operationLog.entries.length).toBe(logCountBefore)
    })

    test('同图内目标边已消失：确认关闭浮空窗且不提交', async () => {
        openEdge('edge-g12')
        await useGraphOperation().commitToCurrentGraph([{ type: 'delete_edge', edgeId: 'edge-g12' }])
        const store = useGraphStore()
        const logCountBefore = store.operationLog.entries.length
        mockPresentCanvasFeedback.mockClear()

        const result = await tool.onConfirmFloatingWindowEdit('新边标签', '')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
        expect(useFloatingWindow().floatingData.value).toBeNull()
        expect(store.graphView!.edges.some((e) => e.id === 'edge-g12')).toBe(false)
        expect(store.operationLog.entries.length).toBe(logCountBefore)
    })

    test('无浮空窗数据：返回 false 且不提示', async () => {
        const result = await tool.onConfirmFloatingWindowEdit('新标签', '')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
    })

    test('切图后旧浮空窗未提交编辑作废：不写入新图且关闭浮空窗', async () => {
        openNode('node-g1')

        const otherGraphId = 'graph-t07-other' as GraphId
        const otherGraph = assembleGraph({
            id: otherGraphId,
            kind: 'root',
            title: '另一张图',
            nodes: [
                createNode({
                    id: 'node-g1' as NodeId,
                    graphId: otherGraphId,
                    label: '另一图节点',
                    position: { x: 900, y: 600 },
                }),
            ],
            edges: [],
        })
        await commitGraphs({ upserts: [otherGraph], deletes: [] })
        await useLifecycle().registerAllGraphs()
        await useGraphStore().loadGraphToView(otherGraphId)
        mockPresentCanvasFeedback.mockClear()

        const result = await tool.onConfirmFloatingWindowEdit('旧图里的新标签', '旧摘要')

        expect(result).toBe(false)
        expect(mockPresentCanvasFeedback).not.toHaveBeenCalled()
        expect(useFloatingWindow().floatingData.value).toBeNull()
        const node = useGraphStore().graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(node.label).toBe('另一图节点')
        expect(node.graphId).toBe(otherGraphId)
        expect(node.position).toEqual({ x: 900, y: 600 })
    })

    test('同图编辑只基于当前节点更新 label/summary，不覆盖位置等当前字段', async () => {
        openNode('node-g3')
        const moveResult = await useGraphOperation().commitToCurrentGraph([
            { type: 'move_node', nodeId: 'node-g3' as NodeId, position: { x: 999, y: 888 } },
        ])
        expect(moveResult.valid).toBe(true)
        mockPresentCanvasFeedback.mockClear()

        const result = await tool.onConfirmFloatingWindowEdit('新标签', '新摘要')

        expect(result).toBe(true)
        const store = useGraphStore()
        const node = store.graphView!.nodes.find((n) => n.id === 'node-g3')!
        expect(node).toMatchObject({
            id: 'node-g3',
            graphId: store.graphView!.id,
            label: '新标签',
            summary: '新摘要',
            childGraphId: 'sub-golden',
            position: { x: 999, y: 888 },
        })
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
