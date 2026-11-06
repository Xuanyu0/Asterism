/**
 * tools/toolbar/fold.test.ts
 *
 * 功能：
 *     折叠/展开工具（useFoldTool）的集成测试。
 *     覆盖激活、折叠节点、展开节点、非依赖节点、停用。
 *
 * 规则：
 *     1. 使用金牌图作为测试数据。
 *     2. 每个测试独立环境（beforeEach 重置 store 单例和持久化介质）。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { useFoldTool } from './fold'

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

describe('useFoldTool', () => {
    let handler: ReturnType<typeof useFoldTool>

    beforeEach(async () => {
        handler = useFoldTool()
        handler.activate()
    })

    test('激活后 isActive 为 true', async () => {
        expect(handler.isActive).toBe(true)
    })

    test('onNodeClick 折叠节点', async () => {
        await handler.onNodeClick!('node-g2')

        const store = useGraphStore()
        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBeGreaterThan(0)
    })

    test('再次点击同一节点展开', async () => {
        await handler.onNodeClick!('node-g2')

        const store = useGraphStore()
        const foldCount = store.graphView!.cognitiveState.foldedDependencies.length
        expect(foldCount).toBeGreaterThan(0)

        // 再次点击同一个节点展开
        await handler.onNodeClick!('node-g2')
        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBe(0)
    })

    test('折叠非依赖节点不改变 foldedDependencies', async () => {
        const store = useGraphStore()
        const before = store.graphView!.cognitiveState.foldedDependencies.length
        await handler.onNodeClick!('node-g6')
        const after = store.graphView!.cognitiveState.foldedDependencies.length
        expect(after).toBe(before)
    })

    test('对无依赖节点折叠被 gate 拦住（不提交、有 notification）', async () => {
        // node-g6 无有向实边前置依赖 → gateDependencyCollapse 命中 NO_DEPENDENCY_TO_COLLAPSE
        const store = useGraphStore()
        const before = store.graphView!.cognitiveState.foldedDependencies.length
        await handler.onNodeClick!('node-g6')

        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBe(before)
        expect(handler.notification).not.toBeNull()
    })

    test('deactivate 取消激活', async () => {
        handler.deactivate()
        expect(handler.isActive).toBe(false)
    })
})
