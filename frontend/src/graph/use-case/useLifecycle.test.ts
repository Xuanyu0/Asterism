/**
 * useLifecycle.test.ts
 *
 * 功能：
 *     生命周期用例层（useLifecycle）的单元测试。
 *     覆盖 registerAllGraphs 的全量注册（只注册）、validateRegistryOnStartup 的 base case 校验、
 *     restoreLastActiveRootId 的恢复与异常路径
 *     （kind 非 root / corrupted / missing / 无历史）、ensureWorkspaceRoot 的恢复复用与兜底创建。
 *
 * 规则：
 *     1. 使用金牌图（graph-golden 根图 + sub-golden 子图）作为恢复测试数据。
 *     2. 用例层为模块级单例，方法内部每次解析当前 store 单例——每用例经
 *        resetGraphStoreForTests 重置 store 实现隔离。
 *     3. restoreLastActiveRootId 依赖注册表（调用前提：registerAllGraphs 已执行），
 *        相关用例先调 registerAllGraphs 预注册（与 Graph.vue 启动时序一致）。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { registerGraph } from '@/graph/utils/graph_registry'
import { commitGraphs, loadGraph, saveLastActiveRootId, loadLastActiveRootId } from '@/persistence'
import * as graphMedium from '@/persistence/medium/indexed_db'
import * as viewMedium from '@/persistence/medium/local_storage'
import { createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'
import { useLifecycle } from './useLifecycle'
import { useGraphOperation } from './useGraphOperation'

import type { GraphData, GraphId, NodeId } from '@my-project/graph-engine'

describe('useLifecycle', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        viewMedium.resetMediumForTests()
        await graphMedium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        viewMedium.resetMediumForTests()
        await graphMedium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('registerAllGraphs 全量注册所有持久化图（只注册，无返回值）', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        const store = useGraphStore()
        const lifecycle = useLifecycle()

        const result = await lifecycle.registerAllGraphs()

        expect(result).toBeUndefined()
        // 全量注册：根图、子图、其他图谱树（银牌）均被注册，不再按图谱树过滤
        expect(store.graphRegistry.has('graph-golden' as GraphId)).toBe(true)
        expect(store.graphRegistry.has('sub-golden' as GraphId)).toBe(true)
        expect(store.graphRegistry.has('graph-silver' as GraphId)).toBe(true)
        expect(store.graphRegistry.has('sub-silver' as GraphId)).toBe(true)
    })

    test('registerAllGraphs：损坏图入开发者通道报告，健康图仍正常注册', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        await graphMedium.writeBatchAtomically([{ key: 'graph:graph-corrupt', value: 'not-valid-json{{{' }], [])
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const store = useGraphStore()
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()

        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('CORRUPTED_GRAPH'))
        expect(store.graphRegistry.has('graph-golden' as GraphId)).toBe(true)
    })

    test('R04 registerAllGraphs 替换注册表引用：当前视图跟随磁盘新图更新', async () => {
        const oldGraph: GraphData = {
            id: 'graph-r04' as GraphId,
            kind: 'root',
            title: '旧标题',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        await commitGraphs({ upserts: [oldGraph], deletes: [] })
        const store = useGraphStore()
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()
        expect(await store.loadGraphToView('graph-r04' as GraphId)).toBe(true)
        const previousRegistry = store.graphRegistry
        const previousView = store.graphView

        const newGraph: GraphData = {
            ...oldGraph,
            title: '导入标题',
            nodes: [createNode({ id: 'node-new' as NodeId, graphId: oldGraph.id, label: 'new' })],
        }
        // 模拟外部写入磁盘（导入成功后 registerAllGraphs 从持久化重读）
        await commitGraphs({ upserts: [newGraph], deletes: [] })

        await lifecycle.registerAllGraphs()

        expect(store.graphRegistry).not.toBe(previousRegistry)
        expect(previousRegistry.get('graph-r04' as GraphId)?.title).toBe('旧标题')
        expect(store.graphView).not.toBe(previousView)
        expect(store.graphView?.title).toBe('导入标题')
        expect(store.graphView?.nodes.map((node) => node.id)).toEqual(['node-new'])
        expect(store.graphPath).toEqual(['graph-r04'])
    })

    test('R04 registerAllGraphs 替换注册表后按父链重建当前 graphPath', async () => {
        const rootA: GraphData = {
            id: 'graph-root-a' as GraphId,
            kind: 'root',
            title: 'A',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        const rootB: GraphData = { ...rootA, id: 'graph-root-b' as GraphId, title: 'B' }
        const sub: GraphData = {
            id: 'graph-sub' as GraphId,
            kind: 'subgraph',
            title: '子图',
            parentGraphId: 'graph-root-a' as GraphId,
            ownerNodeId: 'node-owner' as NodeId,
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        await commitGraphs({ upserts: [rootA, rootB, sub], deletes: [] })
        const store = useGraphStore()
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()
        expect(await store.loadGraphToView('graph-sub' as GraphId)).toBe(true)
        expect(store.graphPath).toEqual(['graph-root-a', 'graph-sub'])

        const movedSub: GraphData = { ...sub, parentGraphId: 'graph-root-b' as GraphId }
        await commitGraphs({ upserts: [movedSub], deletes: [] })
        await lifecycle.registerAllGraphs()

        expect(store.graphPath).toEqual(['graph-root-b', 'graph-sub'])
        expect(store.graphView?.id).toBe('graph-sub')
    })

    test('graphRegistryRevision：仅 registerAllGraphs 递增，普通提交与切图不递增', async () => {
        const graph: GraphData = {
            id: 'graph-revision' as GraphId,
            kind: 'root',
            title: '修订图',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        await commitGraphs({ upserts: [graph], deletes: [] })
        const store = useGraphStore()
        const lifecycle = useLifecycle()
        expect(store.graphRegistryRevision).toBe(0)

        await lifecycle.registerAllGraphs()
        expect(store.graphRegistryRevision).toBe(1)

        expect(await store.loadGraphToView('graph-revision' as GraphId)).toBe(true)
        expect(store.graphRegistryRevision).toBe(1)

        const validation = await useGraphOperation().commitToCurrentGraph([
            {
                type: 'add_node',
                node: createNode({
                    id: 'node-revision' as NodeId,
                    graphId: graph.id,
                    label: '普通提交节点',
                    position: { x: 0, y: 0 },
                }),
            },
        ])
        expect(validation.valid).toBe(true)
        expect(store.graphRegistryRevision).toBe(1)

        await lifecycle.registerAllGraphs()
        expect(store.graphRegistryRevision).toBe(2)
    })

    test('restoreLastActiveRootId：健康根图 → 返回根图 ID 且不清理', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        saveLastActiveRootId('graph-golden' as GraphId)
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()
        const rootId = lifecycle.restoreLastActiveRootId()

        expect(rootId).toBe('graph-golden')
        expect(loadLastActiveRootId()).toBe('graph-golden')
    })

    test('restoreLastActiveRootId：lastActiveRootId 指向非根图 → 报告 + 清理 + 返回 null', async () => {
        await commitGraphs({
            upserts: [
                {
                    id: 'graph-sub' as GraphId,
                    kind: 'subgraph',
                    title: '子图',
                    parentGraphId: 'graph-golden' as GraphId,
                    ownerNodeId: 'node-x' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
            ],
            deletes: [],
        })
        saveLastActiveRootId('graph-sub' as GraphId)
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()
        const rootId = lifecycle.restoreLastActiveRootId()

        expect(rootId).toBeNull()
        expect(loadLastActiveRootId()).toBeNull()
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[data-integrity]'))
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('LAST_ACTIVE_NOT_ROOT'))
    })

    test('restoreLastActiveRootId：lastActiveRootId 指向损坏图 → 报告 + 清理 + 返回 null', async () => {
        await graphMedium.writeBatchAtomically([{ key: 'graph:graph-corrupt', value: 'not-valid-json{{{' }], [])
        saveLastActiveRootId('graph-corrupt' as GraphId)
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()
        const rootId = lifecycle.restoreLastActiveRootId()

        expect(rootId).toBeNull()
        expect(loadLastActiveRootId()).toBeNull()
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('CORRUPTED_GRAPH'))
    })

    test('restoreLastActiveRootId：lastActiveRootId 指向已删图 → 静默清理 + 返回 null', async () => {
        saveLastActiveRootId('graph-deleted' as GraphId)
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const lifecycle = useLifecycle()

        await lifecycle.registerAllGraphs()
        const rootId = lifecycle.restoreLastActiveRootId()

        expect(rootId).toBeNull()
        expect(loadLastActiveRootId()).toBeNull()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    test('restoreLastActiveRootId：无历史 → 返回 null 且不清理', async () => {
        const lifecycle = useLifecycle()

        const rootId = lifecycle.restoreLastActiveRootId()

        expect(rootId).toBeNull()
        expect(loadLastActiveRootId()).toBeNull()
    })

    test('ensureWorkspaceRoot：无健康根图时创建兜底根图（新图谱）并经 commitBatchToGraphs', async () => {
        const store = useGraphStore()
        const commitSpy = vi.spyOn(store, 'commitBatchToGraphs')
        const lifecycle = useLifecycle()

        const rootId = await lifecycle.ensureWorkspaceRoot()

        expect(rootId).toBeTruthy()
        expect(commitSpy).toHaveBeenCalledTimes(1)
        // registry 可查（add_graph 信号已注册）
        expect(store.graphRegistry.has(rootId)).toBe(true)
        // 持久化可见
        const result = await loadGraph(rootId)
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.value.kind).toBe('root')
            expect(result.value.title).toBe('新图谱')
        }
    })

    test('ensureWorkspaceRoot：有健康根图时返回恢复的根图 ID，不创建新图', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        saveLastActiveRootId('graph-golden' as GraphId)
        const store = useGraphStore()
        const commitSpy = vi.spyOn(store, 'commitBatchToGraphs')
        const lifecycle = useLifecycle()

        // 与 Graph.vue 启动时序一致：先全量注册，ensureWorkspaceRoot 只恢复不注册
        await lifecycle.registerAllGraphs()
        const rootId = await lifecycle.ensureWorkspaceRoot()

        expect(rootId).toBe('graph-golden')
        expect(commitSpy).not.toHaveBeenCalled()
    })

    test('validateRegistryOnStartup：注册表合法 → baseValidationResult 为 null 且无 console 输出', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        const lifecycle = useLifecycle()
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

        await lifecycle.registerAllGraphs()
        lifecycle.validateRegistryOnStartup()

        const store = useGraphStore()
        expect(store.baseValidationResult).toBeNull()
        expect(errorSpy).not.toHaveBeenCalled()
    })

    test('validateRegistryOnStartup：注册表含违规 → baseValidationResult / lastValidationResult 同步，响亮报告一次', async () => {
        const store = useGraphStore()
        const broken: GraphData = {
            id: 'graph-broken' as GraphId,
            kind: 'subgraph',
            title: '断链子图',
            parentGraphId: 'graph-ghost' as GraphId,
            ownerNodeId: 'node-x' as NodeId,
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        registerGraph(store.graphRegistry, broken)
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const lifecycle = useLifecycle()

        lifecycle.validateRegistryOnStartup()

        const baseResult = store.baseValidationResult
        expect(baseResult?.valid).toBe(false)
        expect(baseResult?.issues.some((issue) => issue.code === 'GRAPH_ROOT_UNRESOLVABLE')).toBe(true)
        // lastValidationResult 同步为同一结果
        expect(store.lastValidationResult).toEqual(baseResult)
        // 响亮报告一次：含违规数、错误码与补救指引
        expect(errorSpy).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[data-integrity]'))
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('REGISTRY_INVALID'))
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('GRAPH_ROOT_UNRESOLVABLE'))
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('条违规'))
        // 补救指引按「介质中立」措辞断言：不点名 localStorage（P2 起图数据落 IndexedDB，双介质并存）
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('重新初始化'))
    })
})
