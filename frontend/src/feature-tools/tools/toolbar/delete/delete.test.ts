/**
 * 删除工具（createDeleteTool）的命令与行为测试。
 *
 * @remarks
 * 绑定表已归入族级 config，工具只暴露命令；测试直接构造观测传给命令并断言其行为。
 * 删除流程为悬停高亮 + 单击即删，不再有二次确认与删除提示。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import {
    CANVAS_DELETE_OUTLINE_WIDTH,
    CANVAS_EDGE_BASE_COLOR,
    CANVAS_NODE_OUTLINE_OFFSET,
    CANVAS_WARNING_COLOR,
} from '@/cytoscape/cy_style'
import { createDeleteTool, EDGE_HIGHLIGHT_ANIMATION, NODE_HIGHLIGHT_ANIMATION } from './delete'

import type { GraphId } from '@my-project/graph-engine'
import type { Hit, Point, EventRuntimeData } from '@/input/types'

const { mockSetOwnerClasses, mockAnimateElementStyle } = vi.hoisted(() => ({
    mockSetOwnerClasses: vi.fn(),
    mockAnimateElementStyle: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        setOwnerClasses: mockSetOwnerClasses,
        animateElementStyle: mockAnimateElementStyle,
    }),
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

function hoverNode(handler: ReturnType<typeof createDeleteTool>, nodeId: string): void {
    handler.highlightNodeAtPointer(observe({ kind: 'node', id: nodeId }))
}

function hoverEdge(handler: ReturnType<typeof createDeleteTool>, edgeId: string): void {
    handler.highlightEdgeAtPointer(observe({ kind: 'edge', id: edgeId }))
}

function clickNode(handler: ReturnType<typeof createDeleteTool>, nodeId: string): void | Promise<void> {
    return handler.deleteNodeAtPointer(observe({ kind: 'node', id: nodeId }))
}

function clickEdge(handler: ReturnType<typeof createDeleteTool>, edgeId: string): void | Promise<void> {
    return handler.deleteEdgeAtPointer(observe({ kind: 'edge', id: edgeId }))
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
})

test('命中种类不符：命令空返回，不上报，不改视觉', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const tool = createDeleteTool()

    expect(tool.deleteNodeAtPointer(observe({ kind: 'edge', id: 'edge-g12' }))).toBeUndefined()
    expect(tool.deleteEdgeAtPointer(observe({ kind: 'unknown' }))).toBeUndefined()
    tool.highlightNodeAtPointer(observe({ kind: 'edge', id: 'edge-g12' }))
    tool.highlightEdgeAtPointer(observe({ kind: 'unknown' }))
    expect(mockSetOwnerClasses).not.toHaveBeenCalled()
    expect(mockAnimateElementStyle).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()

    errorSpy.mockRestore()
})

describe('createDeleteTool 行为', () => {
    let handler: ReturnType<typeof createDeleteTool>

    beforeEach(async () => {
        handler = createDeleteTool()
        handler.activate()
    })

    test('激活后 isActive 为 true', () => {
        expect(handler.isActive).toBe(true)
    })

    test('悬停节点：声明描边过渡并高亮该节点', () => {
        hoverNode(handler, 'node-g1')
        expect(mockAnimateElementStyle).toHaveBeenCalledWith(
            new Map([['node-g1', { 'outline-width': CANVAS_DELETE_OUTLINE_WIDTH }]]),
            NODE_HIGHLIGHT_ANIMATION,
        )
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['node-g1'], 'delete-target')
    })

    test('悬停边：声明线色过渡并高亮该边', () => {
        hoverEdge(handler, 'edge-g12')
        expect(mockAnimateElementStyle).toHaveBeenCalledWith(
            new Map([
                [
                    'edge-g12',
                    {
                        'line-color': CANVAS_WARNING_COLOR,
                        'target-arrow-color': CANVAS_WARNING_COLOR,
                    },
                ],
            ]),
            EDGE_HIGHLIGHT_ANIMATION,
        )
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['edge-g12'], 'delete-target')
    })

    test('同一目标重复悬停不重启过渡', () => {
        hoverNode(handler, 'node-g1')
        hoverNode(handler, 'node-g1')
        expect(mockAnimateElementStyle).toHaveBeenCalledTimes(1)
    })

    test('悬停空白：声明反向过渡并清除高亮', () => {
        hoverNode(handler, 'node-g1')
        handler.clearHoverHighlight()
        expect(mockAnimateElementStyle).toHaveBeenLastCalledWith(
            new Map([
                [
                    'node-g1',
                    {
                        'outline-width': 0,
                        'outline-color': CANVAS_WARNING_COLOR,
                        'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                    },
                ],
            ]),
            {
                durationMs: 90,
                easing: 'ease-out',
            },
        )
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', [], 'delete-target')
    })

    test('切换目标：先把旧目标动画回默认，再高亮新目标', () => {
        hoverNode(handler, 'node-g1')
        hoverEdge(handler, 'edge-g12')

        expect(mockAnimateElementStyle).toHaveBeenNthCalledWith(
            2,
            new Map([
                [
                    'node-g1',
                    {
                        'outline-width': 0,
                        'outline-color': CANVAS_WARNING_COLOR,
                        'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                    },
                ],
            ]),
            {
                durationMs: 90,
                easing: 'ease-out',
            },
        )
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['edge-g12'], 'delete-target')
    })

    test('单击节点立即删除', async () => {
        await clickNode(handler, 'node-g2')

        const store = useGraphStore()
        expect(store.graphView!.nodes.length).toBe(5)
        expect(store.graphView!.edges.length).toBe(2)
    })

    test('单击边立即删除', async () => {
        await clickEdge(handler, 'edge-g12')

        const store = useGraphStore()
        expect(store.graphView!.edges.length).toBe(3)
    })

    test('抽象节点删除：单击即递归删除子图树（子图从 registry 消失，死图不残留）', async () => {
        const store = useGraphStore()
        expect(store.graphRegistry.has('sub-golden' as GraphId)).toBe(true)

        await clickNode(handler, 'node-g3')

        expect(store.graphView!.nodes.map((n) => n.id)).not.toContain('node-g3')
        expect(store.graphView!.nodes.length).toBe(5)
        expect(store.graphView!.edges.length).toBe(3)
        expect(store.graphRegistry.has('sub-golden' as GraphId)).toBe(false)
    })

    test('删除成功后清空 delete-target 视觉', async () => {
        await clickNode(handler, 'node-g2')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', [], 'delete-target')
    })

    test('deactivate 清空 delete-target 视觉', () => {
        hoverNode(handler, 'node-g1')
        handler.deactivate()
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', [], 'delete-target')
        expect(handler.isActive).toBe(false)
    })

    test('不再产生删除提示', () => {
        hoverNode(handler, 'node-g1')
        expect(handler.notification).toBeNull()
        handler.clearHoverHighlight()
        expect(handler.notification).toBeNull()
    })
})
