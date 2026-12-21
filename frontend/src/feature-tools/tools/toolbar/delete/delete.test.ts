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
import { assembleGraph, createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'
import { createDeleteTool } from './delete'

import type { GraphData, GraphId, NodeId } from '@my-project/graph-engine'
import type { Hit, Point, EventRuntimeData } from '@/input/types'

const { mockDeclareSelectedStyle } = vi.hoisted(() => ({
    mockDeclareSelectedStyle: vi.fn(),
}))

// 工具测试只关心语义声明：选中与删除危险交给效果层，属性值不在本层断言。
vi.mock('@/feature-tools/capabilities/visual-effect/declare_styles', () => ({
    declareSelectedStyle: mockDeclareSelectedStyle,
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
    expect(mockDeclareSelectedStyle).not.toHaveBeenCalled()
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

    test('悬停节点：声明删除危险样式', () => {
        hoverNode(handler, 'node-g1')
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('delete', ['node-g1'], 'node', { danger: true })
    })

    test('悬停边：声明删除危险样式', () => {
        hoverEdge(handler, 'edge-g12')
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('delete', ['edge-g12'], 'edge', { danger: true })
    })

    test('同一目标重复悬停不重复声明', () => {
        hoverNode(handler, 'node-g1')
        hoverNode(handler, 'node-g1')
        expect(mockDeclareSelectedStyle).toHaveBeenCalledTimes(1)
    })

    test('悬停空白：声明节点清除态', () => {
        hoverNode(handler, 'node-g1')
        handler.clearHoverHighlight()
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('delete', ['node-g1'], 'node-clear')
    })

    test('切换目标：先把旧目标切到清除态，再高亮新目标', () => {
        hoverNode(handler, 'node-g1')
        hoverEdge(handler, 'edge-g12')

        expect(mockDeclareSelectedStyle).toHaveBeenNthCalledWith(2, 'delete', ['node-g1'], 'node-clear')
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('delete', ['edge-g12'], 'edge', { danger: true })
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

    test('删除成功后把节点声明切到清除态', async () => {
        hoverNode(handler, 'node-g2')
        await clickNode(handler, 'node-g2')
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('delete', ['node-g2'], 'node-clear')
    })

    test('deactivate 撤销删除声明', () => {
        hoverNode(handler, 'node-g1')
        handler.deactivate()
        expect(mockDeclareSelectedStyle).toHaveBeenLastCalledWith('delete', [], 'node')
        expect(handler.isActive).toBe(false)
    })

    test('不再产生删除提示', () => {
        hoverNode(handler, 'node-g1')
        expect(handler.notification).toBeNull()
        handler.clearHoverHighlight()
        expect(handler.notification).toBeNull()
    })

    test('两棵根树含同名抽象节点：只删除当前视图树，不误删另一棵树', async () => {
        const store = useGraphStore()
        const G = 'tree-g' as GraphId
        const H = 'tree-h' as GraphId
        const J = 'tree-j' as GraphId
        const K = 'tree-k' as GraphId

        const h = assembleGraph({
            id: H,
            kind: 'subgraph',
            parentGraphId: G,
            ownerNodeId: 'shared' as NodeId,
            nodes: [createNode({ id: 'h1' as NodeId, graphId: H, label: 'h1' })],
            edges: [],
        })
        const k = assembleGraph({
            id: K,
            kind: 'subgraph',
            parentGraphId: J,
            ownerNodeId: 'shared' as NodeId,
            nodes: [createNode({ id: 'k1' as NodeId, graphId: K, label: 'k1' })],
            edges: [],
        })
        const g = assembleGraph({
            id: G,
            nodes: [createNode({ id: 'shared' as NodeId, graphId: G, label: 'G-shared', childGraphId: H })],
            edges: [],
        })
        const j = assembleGraph({
            id: J,
            nodes: [createNode({ id: 'shared' as NodeId, graphId: J, label: 'J-shared', childGraphId: K })],
            edges: [],
        })

        await commitGraphs({ upserts: [g, h, j, k] as GraphData[], deletes: [] })
        await useLifecycle().registerAllGraphs()
        await store.loadGraphToView(J)

        const tool = createDeleteTool()
        await clickNode(tool, 'shared')

        expect(store.graphRegistry.get(G)!.nodes.map((n) => n.id)).toEqual(['shared'])
        expect(store.graphRegistry.get(H)!.nodes.map((n) => n.id)).toEqual(['h1'])
        expect(store.graphRegistry.get(J)!.nodes).toHaveLength(0)
        expect(store.graphRegistry.has(K)).toBe(false)
    })
})
