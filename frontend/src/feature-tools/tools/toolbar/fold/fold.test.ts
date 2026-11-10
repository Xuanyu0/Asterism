/**
 * 折叠/展开工具（useFoldTool）的绑定与行为测试。
 *
 * @remarks
 * 工具不再暴露事件转发口：测试按激活子工具组查表并执行绑定。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { useFoldTool } from './fold'
import { matches } from '@/input/binding_match'
import { useInputState } from '@/input/input_state'

import type { Hit, InputEvent, Point } from '@/input/types'
import type { Tool } from '@/feature-tools/types'
import { TOP_TOOL } from '../../../types'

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
})

describe('useFoldTool 绑定', () => {
    test('bindings 只有 null 一组，只声明一条左键单击节点绑定', () => {
        const handler = useFoldTool()

        expect([...handler.bindings.keys()]).toEqual([TOP_TOOL])
        expect(handler.subTool()).toBeNull()
        const group = handler.bindings.get(TOP_TOOL)!
        expect(group).toHaveLength(1)
        expect(group[0]!.when).toMatchObject({
            device: 'pointer',
            key: 'left',
            form: 'click',
            hit: 'node',
            modifiers: '',
        })
    })
})

describe('useFoldTool 行为', () => {
    let handler: ReturnType<typeof useFoldTool>

    beforeEach(async () => {
        handler = useFoldTool()
        handler.activate()
    })

    test('激活后 isActive 为 true', () => {
        expect(handler.isActive).toBe(true)
    })

    test('单击节点折叠节点', async () => {
        await clickNode(handler, 'node-g2')

        const store = useGraphStore()
        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBeGreaterThan(0)
    })

    test('再次单击同一节点展开', async () => {
        await clickNode(handler, 'node-g2')

        const store = useGraphStore()
        const foldCount = store.graphView!.cognitiveState.foldedDependencies.length
        expect(foldCount).toBeGreaterThan(0)

        await clickNode(handler, 'node-g2')
        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBe(0)
    })

    test('折叠非依赖节点不改变 foldedDependencies', async () => {
        const store = useGraphStore()
        const before = store.graphView!.cognitiveState.foldedDependencies.length
        await clickNode(handler, 'node-g6')
        const after = store.graphView!.cognitiveState.foldedDependencies.length
        expect(after).toBe(before)
    })

    test('对无依赖节点折叠被 gate 拦住（不提交、有 notification）', async () => {
        const store = useGraphStore()
        const before = store.graphView!.cognitiveState.foldedDependencies.length
        await clickNode(handler, 'node-g6')

        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBe(before)
        expect(handler.notification).not.toBeNull()
    })

    test('deactivate 取消激活', () => {
        handler.deactivate()
        expect(handler.isActive).toBe(false)
    })
})
