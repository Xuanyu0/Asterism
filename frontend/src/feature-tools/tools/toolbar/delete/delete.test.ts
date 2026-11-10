/**
 * 删除工具（useDeleteTool）的绑定与行为测试。
 *
 * @remarks
 * 工具不再暴露事件转发口：测试按激活子工具组查表并执行绑定。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { useDeleteTool } from './delete'
import { matches } from '@/input/binding_match'
import { useInputState } from '@/input/input_state'

import type { GraphId } from '@my-project/graph-engine'
import type { Hit, InputEvent, Point } from '@/input/types'
import type { Tool } from '@/feature-tools/types'
import { TOP_TOOL } from '../../../types'

const { mockSetOwnerClasses } = vi.hoisted(() => ({
    mockSetOwnerClasses: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        setOwnerClasses: mockSetOwnerClasses,
    }),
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

function clickEdge(handler: Tool, edgeId: string): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', key: 'left', form: 'click', hit: 'edge', modifiers: '' },
        { hit: 'edge', targetId: edgeId },
    )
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
})

describe('useDeleteTool 绑定', () => {
    test('bindings 只有 null 一组，声明节点与边两条左键单击绑定', () => {
        const handler = useDeleteTool()

        expect([...handler.bindings.keys()]).toEqual([TOP_TOOL])
        expect(handler.subTool()).toBeNull()
        const group = handler.bindings.get(TOP_TOOL)!
        expect(group.map((binding) => binding.when)).toEqual([
            { device: 'pointer', key: 'left', form: 'click', hit: 'node', modifiers: '' },
            { device: 'pointer', key: 'left', form: 'click', hit: 'edge', modifiers: '' },
        ])
    })
})

describe('useDeleteTool 行为', () => {
    let handler: ReturnType<typeof useDeleteTool>

    beforeEach(async () => {
        handler = useDeleteTool()
        handler.activate()
    })

    test('激活后 isActive 为 true', () => {
        expect(handler.isActive).toBe(true)
    })

    test('首次单击节点标记待定', async () => {
        await clickNode(handler, 'node-g1')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['node-g1'], 'delete-target')
    })

    test('两次单击同一节点确认删除', async () => {
        // 目标选 node-g2（无同树其他子图的引用节点指向它）
        await clickNode(handler, 'node-g2')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['node-g2'], 'delete-target')
        await clickNode(handler, 'node-g2')

        const store = useGraphStore()
        expect(store.graphView!.nodes.length).toBe(5)
    })

    test('删除节点级联删除关联边', async () => {
        await clickNode(handler, 'node-g2')
        await clickNode(handler, 'node-g2')

        const store = useGraphStore()
        expect(store.graphView!.nodes.length).toBe(5)
        expect(store.graphView!.edges.length).toBe(2)
    })

    test('抽象节点删除：递归删除子图树（子图从 registry 消失，死图不残留）', async () => {
        const store = useGraphStore()
        expect(store.graphRegistry.has('sub-golden' as GraphId)).toBe(true)

        await clickNode(handler, 'node-g3')
        await clickNode(handler, 'node-g3')

        expect(store.graphView!.nodes.map((n) => n.id)).not.toContain('node-g3')
        expect(store.graphView!.nodes.length).toBe(5)
        expect(store.graphView!.edges.length).toBe(3)
        expect(store.graphRegistry.has('sub-golden' as GraphId)).toBe(false)
    })

    test('notification：抽象节点 pending 时文案含"（及其子图）"', async () => {
        await clickNode(handler, 'node-g3')
        expect(handler.notification!.message).toContain('（及其子图）')
    })

    test('notification：非抽象节点 pending 时保持原文案（不含"及其子图"）', async () => {
        await clickNode(handler, 'node-g1')
        expect(handler.notification!.message).toBe('再次点击将删除："知识节点A"')
        expect(handler.notification!.message).not.toContain('（及其子图）')
    })

    test('两次单击不同节点切换目标', async () => {
        await clickNode(handler, 'node-g1')
        await clickNode(handler, 'node-g2')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['node-g2'], 'delete-target')
    })

    test('单击边时推送边 id，并清掉先前的节点高亮', async () => {
        await clickNode(handler, 'node-g1')
        await clickEdge(handler, 'edge-g12')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', ['edge-g12'], 'delete-target')
    })

    test('确认删除成功后清空 delete-target 视觉', async () => {
        await clickNode(handler, 'node-g2')
        await clickNode(handler, 'node-g2')
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', [], 'delete-target')
    })

    test('deactivate 清空 pending 状态与 delete-target 视觉', async () => {
        await clickNode(handler, 'node-g1')
        handler.deactivate()
        expect(mockSetOwnerClasses).toHaveBeenLastCalledWith('delete', [], 'delete-target')
        expect(handler.notification).toBeNull()
        expect(handler.isActive).toBe(false)
    })

    test('notification 状态', async () => {
        expect(handler.notification).toBeNull()
        expect(handler.notification).toBeNull()
        await clickNode(handler, 'node-g1')
        expect(handler.notification).not.toBeNull()
        expect(handler.notification!.visible).toBe(true)
    })
})
