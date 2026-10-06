/**
 * regression.test.ts
 *
 * 功能：
 *     前端 Runtime 回归测试。覆盖核心集成链路：
 *     GraphData 完整性校验、Store 加载、原子操作链路、
 *     fold/expand/undo、持久化往返。
 *
 * 规则：
 *     1. 只测 Runtime 层集成链路，不测引擎纯函数。
 *     2. 所有测试数据通过 test_case_factory 构造，不重复造数据。
 *     3. 每个 describe 独立环境，beforeEach 清零。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs, loadGraph, listRootGraphIds } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2, createSilverTestGraph } from '@/dev/test_case_factory'
import { validateGraph } from '@my-project/graph-engine'
import type { NodeId } from '@my-project/graph-engine'

describe('数据合法性校验', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('金牌图通过全图所有全局规则校验', async () => {
        const golden = await createGoldenTestGraphV2()
        const result = validateGraph(golden)
        expect(result.valid).toBe(true)
    })

    test('银牌图通过全图所有全局规则校验', async () => {
        const silver = await createSilverTestGraph()
        const result = validateGraph(silver)
        expect(result.valid).toBe(true)
    })
})

describe('Store 加载', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('保存并加载金牌图后 graphView 不为 null', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        const loaded = await store.loadGraphToView(golden.id)
        expect(loaded).toBe(true)
        expect(store.graphView).not.toBeNull()
    })

    test('金牌图节点数 === 6', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)
        expect(store.graphView!.nodes.length).toBe(6)
    })

    test('金牌图边数 === 4', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)
        expect(store.graphView!.edges.length).toBe(4)
    })

    test('graphPath 长度 === 1', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)
        expect(store.graphPath.length).toBe(1)
    })
})

describe('原子操作链路', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('add_node：节点数从 6 变为 7', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)

        const result = await useGraphOperation().commitToCurrentGraph([
            {
                type: 'add_node',
                node: {
                    role: 'knowledge',
                    id: 'reg-node-new' as NodeId,
                    graphId: store.graphView!.id,
                    kind: 'real',
                    label: '回归测试节点',
                    summary: '',
                    degree: 0,
                    position: { x: 999, y: 999 },
                },
            },
        ])

        expect(result.valid).toBe(true)
        expect(store.graphView!.nodes.length).toBe(7)
    })
})

describe('fold/expand + undo', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('fold：折叠 node-g2 后 foldedDependencies 非空', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)

        await useGraphOperation().commitToCurrentGraph([
            {
                type: 'collapse_dependency',
                targetNodeId: 'node-g2' as NodeId,
            },
        ])

        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBeGreaterThan(0)
    })

    test('undo：撤销折叠后 foldedDependencies 为空', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)

        await useGraphOperation().commitToCurrentGraph([
            {
                type: 'collapse_dependency',
                targetNodeId: 'node-g2' as NodeId,
            },
        ])

        expect(store.graphView!.cognitiveState.foldedDependencies.length).toBeGreaterThan(0)

        const undone = await store.undo()
        expect(undone).toBe(true)

        const folded = store.graphView!.cognitiveState.foldedDependencies
        expect(folded.length).toBe(0)
    })

    test('非法操作拒绝：delete 不存在的节点', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        const store = useGraphStore()
        await store.loadGraphToView(golden.id)

        const result = await useGraphOperation().commitToCurrentGraph([
            {
                type: 'delete_node',
                nodeId: 'non-existent-node' as NodeId,
            },
        ])

        expect(result.valid).toBe(false)
        expect(store.graphView!.nodes.length).toBe(6)
    })
})

describe('持久化', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('save → load 往返：节点数不变', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })

        const loaded = await loadGraph(golden.id)
        expect(loaded.ok).toBe(true)
        if (loaded.ok) {
            expect(loaded.value.nodes.length).toBe(6)
        }
    })

    test('delete → load 返回 missing', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        await commitGraphs({ upserts: [], deletes: [golden.id] })
        const loaded = await loadGraph(golden.id)
        expect(loaded).toEqual({ ok: false, reason: 'missing' })
    })

    test('listRootGraphIds 包含金牌图 ID', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        const ids = await listRootGraphIds()
        expect(ids.ok).toBe(true)
        if (ids.ok) {
            expect(ids.value).toContain(golden.id)
        }
    })
})
