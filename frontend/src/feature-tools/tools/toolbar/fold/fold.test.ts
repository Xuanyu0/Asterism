/**
 * 折叠/展开工具（createFoldTool）的命令与行为测试。
 *
 * @remarks
 * 绑定表已归入族级 config，工具只暴露命令；测试直接构造观测传给命令并断言其行为。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { createFoldTool } from './fold'

import type { Hit, Point, EventRuntimeData } from '@/input/types'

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

function clickNode(handler: ReturnType<typeof createFoldTool>, nodeId: string): void | Promise<void> {
    return handler.toggleFoldAtPointer(observe({ kind: 'node', id: nodeId }))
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
})

describe('createFoldTool 行为', () => {
    let handler: ReturnType<typeof createFoldTool>

    beforeEach(async () => {
        handler = createFoldTool()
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
