/**
 * useNavigation.test.ts
 *
 * 功能：
 *     导航用例层（useNavigation）的集成测试。
 *     覆盖单例性、导航派生（面包屑 / currentRootId / isAtRoot / parentGraphId / hasCurrentGraph）、
 *     切图与图谱树管理、createRootGraph 统一管道创建（含 opts.id 幂等，空名 / 重名由调用方 title gate 拦住）、
 *     renameRootGraph 更名（update_graph 批构造 / TARGET_NOT_FOUND·gate EMPTY_TITLE·TITLE_DUPLICATE 防御 / 列表重排 / undo·redo 集成）。
 *
 * 规则：
 *     1. 使用金牌图（graph-golden 根图 + sub-golden 子图）作为测试数据。
 *     2. 用例层为模块级单例，computed 求值 / 方法调用时解析当前 store 单例——
 *        每用例独立 store。单例的 computed 会缓存首次求值时的 store 依赖，
 *        因此 beforeEach 经 vi.resetModules() 重建单例，实现真正的按用例隔离。
 *     3. 需要当前图的用例显式加载金牌图（无图态用例不加载）。
 */

import type { GraphId, NodeId } from '@my-project/graph-engine'

import { commitGraphs, loadGraph, saveLastActiveRootId, loadLastActiveRootId } from '@/persistence'
import * as graphMedium from '@/persistence/medium/indexed_db'
import * as viewMedium from '@/persistence/medium/local_storage'
import { createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'

import type { NavigationAPI } from './useNavigation'

describe('useNavigation', () => {
    let navigation: NavigationAPI
    let storeModule: typeof import('@/graph/graph_store')
    let lifecycleModule: typeof import('./useLifecycle')
    let persistenceModule: typeof import('@/persistence')

    beforeEach(async () => {
        // 模块级单例的 computed 缓存首次求值时的 store 依赖；重置模块使每个用例
        // 获得全新单例与全新 computed，配合每用例独立 store 单例实现真正隔离。
        // store 也经动态 import 解析——resetModules 后静态引用指向旧模块实例，
        // 会与用例层内部的新模块实例分叉成两个单例。
        // （vue 为 vitest 外部化依赖，重置后仍为同一实例，不会产生双实例。）
        vi.resetModules()
        viewMedium.resetMediumForTests()
        await graphMedium.resetMediumForTests()
        storeModule = await import('@/graph/graph_store')
        storeModule.resetGraphStoreForTests()
        lifecycleModule = await import('./useLifecycle')
        persistenceModule = await import('@/persistence')
        const mod = await import('./useNavigation')
        navigation = mod.useNavigation()
    })

    /** 写入金牌图、全量注册并加载为当前视图，返回对应 store（无图态用例不调用）。 */
    async function loadGoldenGraph() {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先经 registerAllGraphs 全量注册所有持久化图
        await lifecycleModule.useLifecycle().registerAllGraphs()
        const store = storeModule.useGraphStore()
        await store.loadGraphToView(golden.id)
        return store
    }

    test('模块级单例：多次调用返回同一实例', async () => {
        const mod = await import('./useNavigation')
        expect(mod.useNavigation()).toBe(navigation)
    })

    test('根图视图下派生正确', async () => {
        await loadGoldenGraph()

        expect(navigation.breadcrumb.value).toEqual([{ graphId: 'graph-golden', title: '金牌测试图', isCurrent: true }])
        expect(navigation.currentRootId.value).toBe('graph-golden')
        expect(navigation.isAtRoot.value).toBe(true)
        expect(navigation.parentGraphId.value).toBeNull()
        expect(navigation.hasCurrentGraph.value).toBe(true)
    })

    test('切换到子图后面包屑 / parentGraphId / isAtRoot 随视图更新', async () => {
        const store = await loadGoldenGraph()
        expect(await store.loadGraphToView('sub-golden' as GraphId)).toBe(true)

        expect(navigation.breadcrumb.value).toEqual([
            { graphId: 'graph-golden', title: '金牌测试图', isCurrent: false },
            { graphId: 'sub-golden', title: '金牌子图', isCurrent: true },
        ])
        expect(navigation.currentRootId.value).toBe('graph-golden')
        expect(navigation.isAtRoot.value).toBe(false)
        expect(navigation.parentGraphId.value).toBe('graph-golden')
    })

    test('无图状态：hasCurrentGraph 为 false、currentRootId 为 null', async () => {
        // 不加载任何图：真实"无当前图"路径
        expect(navigation.hasCurrentGraph.value).toBe(false)
        expect(navigation.currentRootId.value).toBeNull()
        expect(navigation.isAtRoot.value).toBe(true)
        expect(navigation.parentGraphId.value).toBeNull()
        expect(navigation.breadcrumb.value).toEqual([])
    })

    test('goToGraph 透传 loadGraphToView：有效图返回 true，无效图返回 false', async () => {
        await loadGoldenGraph()

        expect(await navigation.goToGraph('graph-silver' as GraphId)).toBe(true)
        expect(await navigation.goToGraph('graph-nonexistent' as GraphId)).toBe(false)
    })

    test('listRootGraphInfos 列出持久化根图（含金牌根图）', async () => {
        await loadGoldenGraph()

        const infos = await navigation.listRootGraphInfos()
        expect(infos.some((info) => info.id === 'graph-golden')).toBe(true)
    })

    test('listRootGraphInfos 按标题排序（zh-Hans-CN）', async () => {
        await loadGoldenGraph()
        await navigation.createRootGraph('丙图')
        await navigation.createRootGraph('甲图')
        await navigation.createRootGraph('乙图')

        const titles = (await navigation.listRootGraphInfos()).map((info) => info.title)
        expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')))
    })

    test('getGraphById 按 ID 查询当前注册表', async () => {
        await loadGoldenGraph()

        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌测试图')
        expect(navigation.getGraphById('graph-nonexistent' as GraphId)).toBeUndefined()
    })

    test('createRootGraph 创建根图：registry 可查、持久化可见、listRootGraphInfos 可见', async () => {
        await loadGoldenGraph()

        const id = (await navigation.createRootGraph('新建根图'))!
        expect(id).toBeTruthy()
        // registry 可查（add_graph 信号已注册）
        expect(storeModule.useGraphStore().graphRegistry.has(id)).toBe(true)
        // 持久化可见
        const result = await loadGraph(id)
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.value.title).toBe('新建根图')
        }
        expect(
            (await navigation.listRootGraphInfos()).some((info) => info.id === id && info.title === '新建根图'),
        ).toBe(true)
    })

    test('createRootGraph 指定 ID 幂等：二次调用返回原 ID 且不覆盖已持久化图', async () => {
        await loadGoldenGraph()

        const firstId = await navigation.createRootGraph('原始标题', {
            id: 'graph-fixed' as GraphId,
        })
        expect(firstId).toBe('graph-fixed')
        const firstLoad = await loadGraph('graph-fixed' as GraphId)
        expect(firstLoad.ok).toBe(true)
        if (firstLoad.ok) {
            expect(firstLoad.value.title).toBe('原始标题')
        }

        const secondId = await navigation.createRootGraph('新标题', {
            id: 'graph-fixed' as GraphId,
        })
        expect(secondId).toBe('graph-fixed')
        const secondLoad = await loadGraph('graph-fixed' as GraphId)
        expect(secondLoad.ok).toBe(true)
        if (secondLoad.ok) {
            expect(secondLoad.value.title).toBe('原始标题')
        }
    })

    test('deleteGraphTree 级联删除根图，listRootGraphInfos 不再可见', async () => {
        await loadGoldenGraph()

        const id = (await navigation.createRootGraph('待删除图'))!
        expect((await navigation.listRootGraphInfos()).some((info) => info.id === id)).toBe(true)

        await navigation.deleteGraphTree(id)
        expect((await navigation.listRootGraphInfos()).some((info) => info.id === id)).toBe(false)
    })

    test('deleteGraphTree 级联删除根图及其子图', async () => {
        await loadGoldenGraph()
        const rootId = (await navigation.createRootGraph('待删根图'))!

        // 构造子图并持久化（模拟子图创建结果）
        await commitGraphs({
            upserts: [
                {
                    id: 'sub-todelete' as GraphId,
                    kind: 'subgraph',
                    title: '待删子图',
                    parentGraphId: rootId,
                    ownerNodeId: 'node-x' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
            ],
            deletes: [],
        })
        // 新实现经注册表枚举树成员——子图须先全量注册（与启动时序一致）
        await lifecycleModule.useLifecycle().registerAllGraphs()

        expect((await navigation.listRootGraphInfos()).some((info) => info.id === rootId)).toBe(true)

        await navigation.deleteGraphTree(rootId)

        expect((await navigation.listRootGraphInfos()).some((info) => info.id === rootId)).toBe(false)
        expect(await loadGraph('sub-todelete' as GraphId)).toEqual({
            ok: false,
            reason: 'missing',
        })
    })

    test('deleteGraphTree 防御：当前视图所在根图不可删除', async () => {
        await loadGoldenGraph()

        await navigation.deleteGraphTree('graph-golden' as GraphId)

        expect((await navigation.listRootGraphInfos()).some((info) => info.id === 'graph-golden')).toBe(true)
    })

    test('deleteGraphTree 只触发一次持久化提交：deletes 含整树全部 id、upserts 为空，且不记日志', async () => {
        const store = await loadGoldenGraph()
        const rootId = (await navigation.createRootGraph('待删根图'))!

        await commitGraphs({
            upserts: [
                {
                    id: 'sub-todelete' as GraphId,
                    kind: 'subgraph',
                    title: '待删子图',
                    parentGraphId: rootId,
                    ownerNodeId: 'node-x' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
            ],
            deletes: [],
        })
        await lifecycleModule.useLifecycle().registerAllGraphs()

        // 先经一次记日志的操作（rename 默认 recordLog: true）建立非空日志，
        // 使「删除不进日志」的断言有意义
        await navigation.renameRootGraph('graph-golden' as GraphId, '金牌改名图')
        const entriesBefore = store.operationLog.entries.length
        const cursorBefore = store.operationLog.cursor
        expect(entriesBefore).toBeGreaterThan(0)

        const commitSpy = vi.spyOn(persistenceModule, 'commitGraphs')
        await navigation.deleteGraphTree(rootId)

        // 整树删除只触发一次持久化提交，一批事务删净整棵树
        expect(commitSpy).toHaveBeenCalledTimes(1)
        const change = commitSpy.mock.calls[0]![0]
        expect(change.upserts).toEqual([])
        expect([...change.deletes].sort()).toEqual([rootId, 'sub-todelete'].sort())

        // recordLog: false —— 不记日志、不可撤销（条目数与游标均不变）
        expect(store.operationLog.entries.length).toBe(entriesBefore)
        expect(store.operationLog.cursor).toBe(cursorBefore)
    })

    test('deleteGraphTree 持久化提交失败：注册表与持久化均无变化（无半删），错误经 storageError 可见', async () => {
        const store = await loadGoldenGraph()
        const rootId = (await navigation.createRootGraph('待删根图'))!

        await commitGraphs({
            upserts: [
                {
                    id: 'sub-todelete' as GraphId,
                    kind: 'subgraph',
                    title: '待删子图',
                    parentGraphId: rootId,
                    ownerNodeId: 'node-x' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
            ],
            deletes: [],
        })
        await lifecycleModule.useLifecycle().registerAllGraphs()

        vi.spyOn(persistenceModule, 'commitGraphs').mockResolvedValue({ ok: false, reason: 'quota-exceeded' })
        saveLastActiveRootId(rootId)

        await navigation.deleteGraphTree(rootId)

        // 落盘失败不推进内存：注册表与持久化均保持原样（无半删）
        expect(store.storageError?.reason).toBe('quota-exceeded')
        expect(store.graphRegistry.has(rootId)).toBe(true)
        expect(store.graphRegistry.has('sub-todelete' as GraphId)).toBe(true)
        expect((await loadGraph(rootId)).ok).toBe(true)
        expect((await loadGraph('sub-todelete' as GraphId)).ok).toBe(true)
        // 未实际提交成功：不得清理活动根图偏好
        expect(loadLastActiveRootId()).toBe(rootId)
    })

    test('deleteGraphTree 删除后清除 lastActiveRootId（当它指向被删根图）', async () => {
        await loadGoldenGraph()
        const rootId = (await navigation.createRootGraph('待删根图'))!
        saveLastActiveRootId(rootId)

        // rootId 非当前视图（当前视图为金图）→ 允许删除
        await navigation.deleteGraphTree(rootId)

        expect(loadLastActiveRootId()).toBeNull()
    })

    test('R08 并发切图 + 删除：切到目标后删除被守卫拒绝，无悬空视图', async () => {
        const store = await loadGoldenGraph()
        const rootAId = (await navigation.createRootGraph('并发删除A'))!
        const rootBId = (await navigation.createRootGraph('并发删除B'))!

        // 当前为 A
        expect(await navigation.goToGraph(rootAId)).toBe(true)
        expect(store.graphPath).toEqual([rootAId])
        expect(loadLastActiveRootId()).toBe(rootAId)

        const [goResult] = await Promise.all([
            navigation.goToGraph(rootBId),
            navigation.deleteGraphTree(rootBId),
        ])

        // goToGraph 入队在前：切到 B 后删除构造器看到 graphPath 含 B，静默跳过
        expect(goResult).toBe(true)
        expect(store.graphView?.id).toBe(rootBId)
        expect(store.graphPath).toEqual([rootBId])
        expect(store.graphRegistry.has(rootBId)).toBe(true)
        expect((await loadGraph(rootBId)).ok).toBe(true)
        expect(loadLastActiveRootId()).toBe(rootBId)
    })

    test('renameRootGraph 提交 update_graph 批：registry / 持久化更新、进操作日志、逆元携带旧 title', async () => {
        const store = await loadGoldenGraph()

        const result = await navigation.renameRootGraph('graph-golden' as GraphId, '金牌改名图')
        expect(result.valid).toBe(true)

        // registry 与持久化同步更新
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌改名图')
        const loaded = await loadGraph('graph-golden' as GraphId)
        expect(loaded.ok).toBe(true)
        if (loaded.ok) {
            expect(loaded.value.title).toBe('金牌改名图')
        }

        // recordLog 默认 true：更名进操作日志（undo 逆元来源）
        expect(store.operationLog.entries).toHaveLength(1)
        // 逆元携带操作前旧图全量（含旧 title），undo 时经 update_graph 整图回退
        const reversalOp = store.operationLog.entries[0]?.reversalBatches[0]?.operations[0]
        expect(reversalOp).toMatchObject({
            type: 'update_graph',
            graph: expect.objectContaining({ id: 'graph-golden', title: '金牌测试图' }),
        })
    })

    test('renameRootGraph 构造 graphLevel update_graph 批并显式剔除 updatedAt', async () => {
        await loadGoldenGraph()
        const store = storeModule.useGraphStore()
        const spy = vi.spyOn(store, 'commitBatchToGraphs')
        spy.mockResolvedValue({ validation: { valid: true, issues: [] }, outcome: 'committed' })

        const result = await navigation.renameRootGraph('graph-golden' as GraphId, '金牌改名图')
        expect(result.valid).toBe(true)

        expect(spy).toHaveBeenCalledTimes(1)
        const call = spy.mock.calls[0]
        if (!call) throw new Error('commitBatchToGraphs 未被调用')
        const [argument, options] = call
        // recordLog 默认 true：不传 recordLog: false
        expect(options).toBeUndefined()

        if (typeof argument !== 'function') {
            throw new Error('预期准时参数构造器')
        }
        const preparation = await argument({
            graphRegistry: store.graphRegistry,
            graphView: store.graphView,
            graphPath: store.graphPath,
        })
        if (preparation.kind !== 'commit') {
            throw new Error(`预期 commit 准备，实际 ${preparation.kind}`)
        }

        expect(preparation.batches).toHaveLength(1)
        expect(preparation.batches[0]).toMatchObject({ kind: 'graphLevel' })
        const op = preparation.batches[0]?.operations[0]
        if (!op || op.type !== 'update_graph') {
            throw new Error(`预期 update_graph 操作，实际 ${op?.type ?? 'undefined'}`)
        }
        expect(op.graph.id).toBe('graph-golden')
        expect(op.graph.title).toBe('金牌改名图')
        expect(op.graph.updatedAt).toBeUndefined()
    })

    test('renameRootGraph 防御：目标不在注册表返回 TARGET_NOT_FOUND 且写入 lastValidationResult', async () => {
        await loadGoldenGraph()
        const store = storeModule.useGraphStore()
        const spy = vi.spyOn(store, 'commitBatchToGraphs')

        const result = await navigation.renameRootGraph('graph-ghost' as GraphId, '幽灵图')
        expect(result.valid).toBe(false)
        expect(result.issues).toEqual([
            expect.objectContaining({
                severity: 'error',
                code: 'TARGET_NOT_FOUND',
                targetType: 'graph',
                targetId: 'graph-ghost',
            }),
        ])
        // 统一校验通道：失败结果已同步到 lastValidationResult
        expect(store.lastValidationResult).toEqual(result)
        // 目标检查在准时参数构造器内：构造器基于最新 context 返回 reject
        expect(spy).toHaveBeenCalledTimes(1)
        const argument = spy.mock.calls[0]?.[0]
        if (typeof argument !== 'function') {
            throw new Error('预期准时参数构造器')
        }
        const preparation = await argument({
            graphRegistry: store.graphRegistry,
            graphView: store.graphView,
            graphPath: store.graphPath,
        })
        expect(preparation).toEqual({ kind: 'reject', validation: result })
    })

    test('renameRootGraph 防御：trim 后空名由调用方 gate 拦住（EMPTY_TITLE，不落库）', async () => {
        await loadGoldenGraph()
        const store = storeModule.useGraphStore()

        const result = await navigation.renameRootGraph('graph-golden' as GraphId, '   ')
        expect(result.valid).toBe(false)
        expect(result.issues.some((issue) => issue.code === 'EMPTY_TITLE')).toBe(true)
        expect(store.lastValidationResult).toEqual(result)
        // 整批丢弃：标题未修改、不进操作日志
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌测试图')
        expect(store.operationLog.entries).toHaveLength(0)
    })

    test('renameRootGraph 防御：与已有根图谱重名由调用方 gate 拦住（TITLE_DUPLICATE，不落库）', async () => {
        await loadGoldenGraph()
        const store = storeModule.useGraphStore()
        await navigation.createRootGraph('并列根图')

        const result = await navigation.renameRootGraph('graph-golden' as GraphId, '并列根图')
        expect(result.valid).toBe(false)
        expect(result.issues.some((issue) => issue.code === 'TITLE_DUPLICATE')).toBe(true)
        expect(store.lastValidationResult).toEqual(result)
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌测试图')
        expect(store.operationLog.entries).toHaveLength(0)
    })

    test('createRootGraph 重名：调用方 title gate 拦住（返回 null、不落库）', async () => {
        await loadGoldenGraph()
        const beforeCount = (await navigation.listRootGraphInfos()).filter((info) => info.title === '金牌测试图').length

        const id = await navigation.createRootGraph('金牌测试图')
        // gate TITLE_DUPLICATE：返回 null（不再产生幽灵 id），重名根图数量不变
        expect(id).toBeNull()
        expect((await navigation.listRootGraphInfos()).filter((info) => info.title === '金牌测试图')).toHaveLength(
            beforeCount,
        )
    })

    test('createRootGraph 空名：调用方 title gate 拦住（返回 null、不落库、EMPTY_TITLE）', async () => {
        await loadGoldenGraph()
        const store = storeModule.useGraphStore()
        const beforeCount = (await navigation.listRootGraphInfos()).length

        const id = await navigation.createRootGraph('   ')
        // gate EMPTY_TITLE：返回 null（不产生幽灵 id），根图数量不变
        expect(id).toBeNull()
        expect(await navigation.listRootGraphInfos()).toHaveLength(beforeCount)
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'EMPTY_TITLE')).toBe(true)
    })

    test('R14 并发同名创建：仅一个成功、另一个返回 null，且写 TITLE_DUPLICATE', async () => {
        await loadGoldenGraph()
        const store = storeModule.useGraphStore()

        const [firstId, secondId] = await Promise.all([
            navigation.createRootGraph('并发同名图'),
            navigation.createRootGraph('并发同名图'),
        ])

        const createdIds = [firstId, secondId].filter((id): id is GraphId => id !== null)
        expect(createdIds).toHaveLength(1)
        expect([firstId, secondId].filter((id) => id === null)).toHaveLength(1)
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'TITLE_DUPLICATE')).toBe(true)

        const registryRoots = [...store.graphRegistry.values()].filter(
            (graph) => graph.kind === 'root' && graph.title === '并发同名图',
        )
        expect(registryRoots).toHaveLength(1)
        const listed = (await navigation.listRootGraphInfos()).filter((info) => info.title === '并发同名图')
        expect(listed).toHaveLength(1)
        expect(listed[0]?.id).toBe(createdIds[0])
        expect((await loadGraph(createdIds[0]!)).ok).toBe(true)
    })

    test('renameRootGraph 成功后列表按新标题重排', async () => {
        await loadGoldenGraph()
        const 丙Id = (await navigation.createRootGraph('丙图'))!
        await navigation.createRootGraph('丁图')

        const result = await navigation.renameRootGraph(丙Id, '阿图')
        expect(result.valid).toBe(true)

        const infos = await navigation.listRootGraphInfos()
        expect(infos[0]?.id).toBe(丙Id)
        expect(infos[0]?.title).toBe('阿图')
    })

    test('renameRootGraph 集成：更名后 undo 回退旧 title、redo 重放新 title', async () => {
        const store = await loadGoldenGraph()

        const result = await navigation.renameRootGraph('graph-golden' as GraphId, '金牌改名图')
        expect(result.valid).toBe(true)
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌改名图')

        // undo：逆元批经 buildBatchesFromLogItems 拆分，update_graph 逆元须落在 graphLevel 批
        expect(await store.undo()).toBe(true)
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌测试图')
        const afterUndo = await loadGraph('graph-golden' as GraphId)
        expect(afterUndo.ok).toBe(true)
        if (afterUndo.ok) {
            expect(afterUndo.value.title).toBe('金牌测试图')
        }

        // redo：正向批重放，title 恢复新值
        expect(await store.redo()).toBe(true)
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌改名图')
        const afterRedo = await loadGraph('graph-golden' as GraphId)
        expect(afterRedo.ok).toBe(true)
        if (afterRedo.ok) {
            expect(afterRedo.value.title).toBe('金牌改名图')
        }
    })

    test('R14 并发改名 + 添加节点：构造器读最新 target，不覆盖并发节点', async () => {
        const store = await loadGoldenGraph()
        const operation = (await import('./useGraphOperation')).useGraphOperation()

        const addPromise = operation.commitToCurrentGraph([
            {
                type: 'add_node',
                node: createNode({
                    id: 'node-concurrent-rename' as NodeId,
                    graphId: 'graph-golden' as GraphId,
                    label: '并发新增节点',
                    position: { x: 9000, y: 9000 },
                }),
            },
        ])
        const renamePromise = navigation.renameRootGraph('graph-golden' as GraphId, '并发更名图')

        const [validation, renameResult] = await Promise.all([addPromise, renamePromise])
        expect(validation.valid).toBe(true)
        expect(renameResult.valid).toBe(true)

        const target = store.graphRegistry.get('graph-golden' as GraphId)
        expect(target?.title).toBe('并发更名图')
        expect(target?.nodes.some((node) => node.id === 'node-concurrent-rename')).toBe(true)
    })

    test('R14 undo 改名遇重名被拒：cursor 不变、原图保持新名、lastValidationResult 含 TITLE_DUPLICATE', async () => {
        const store = await loadGoldenGraph()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

        expect((await navigation.renameRootGraph('graph-golden' as GraphId, '金牌改名图')).valid).toBe(true)
        expect(store.operationLog.entries).toHaveLength(1)
        expect(store.operationLog.cursor).toBe(0)

        // 新建占用旧标题的根图（recordLog: false，不改变日志与 redo 栈）
        expect(await navigation.createRootGraph('金牌测试图')).not.toBeNull()

        expect(await store.undo()).toBe(false)
        expect(store.operationLog.cursor).toBe(0)
        expect(store.redoStack).toEqual([])
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌改名图')
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'TITLE_DUPLICATE')).toBe(true)
        const loaded = await loadGraph('graph-golden' as GraphId)
        expect(loaded.ok).toBe(true)
        if (loaded.ok) {
            expect(loaded.value.title).toBe('金牌改名图')
        }

        warnSpy.mockRestore()
    })

    test('R14 redo 改名遇重名被拒：redoStack 保留、原图保持旧名、lastValidationResult 含 TITLE_DUPLICATE', async () => {
        const store = await loadGoldenGraph()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

        expect((await navigation.renameRootGraph('graph-golden' as GraphId, '金牌改名图')).valid).toBe(true)
        expect(await store.undo()).toBe(true)
        expect(store.operationLog.cursor).toBe(-1)
        expect(store.redoStack).toEqual([0])

        // 新建占用新标题的根图（recordLog: false，不清 redoStack）
        expect(await navigation.createRootGraph('金牌改名图')).not.toBeNull()
        expect(store.redoStack).toEqual([0])

        expect(await store.redo()).toBe(false)
        expect(store.redoStack).toEqual([0])
        expect(store.operationLog.cursor).toBe(-1)
        expect(navigation.getGraphById('graph-golden' as GraphId)?.title).toBe('金牌测试图')
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'TITLE_DUPLICATE')).toBe(true)

        warnSpy.mockRestore()
    })

    test('R04 导入同 ID 新图后无需重载：graphView 与面包屑更新为新标题', async () => {
        const store = await loadGoldenGraph()
        const oldView = store.graphView
        expect(navigation.breadcrumb.value[0]?.title).toBe('金牌测试图')

        const importedGraph = { ...oldView!, title: '导入后标题' }
        const { useGraphImport } = await import('./import_graphs')
        const file = makeFile(JSON.stringify({ format: 1, graphs: [importedGraph] }))

        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: true })

        expect(store.graphView).not.toBe(oldView)
        expect(store.graphView?.title).toBe('导入后标题')
        expect(navigation.breadcrumb.value).toEqual([{ graphId: 'graph-golden', title: '导入后标题', isCurrent: true }])
    })
})

/** 用真实 File 承载信封文本（Blob.text 由 tests/setup.ts 补齐）。 */
function makeFile(content: string): File {
    return new File([content], 'envelope.json', { type: 'application/json' })
}
