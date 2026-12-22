/**
 * graph_store.test.ts
 *
 * 功能：
 *     graph_store 错误出口行为的单元测试（08.2 行为变更断言 + 08.3 补全 + oracle 防回归）。
 *     覆盖 loadGraphToView 的 missing / corrupted 出口、祖先链断裂与环的终止行为、
 *     base 校验（乐观模型 base case）写入口守卫与视图切换时的存活。
 *     （createRootGraph 幂等保护已随创建逻辑下沉至 useNavigation，测试见其对应文件。）
 *
 * 规则：
 *     1. validation 通道（lastValidationResult）= 图规则校验专用；missing 静默；
 *        corrupted 走开发者通道（console.warn）。
 *     2. missing / corrupted 断言以预置 sentinel 证明"既不写也不清 lastValidationResult"。
 *     3. 祖先链断裂 / 环的报告归引擎注册表不变量；buildGraphPath 只终止回溯（visited），
 *        不再产出开发者通道输出，断言其不死循环（graphPath 终止断言）。
 *     4. 规则校验路径（commitBatchToGraphs / 工具层）的 lastValidationResult 行为由
 *        useGraphOperation 测试覆盖，不在此重复。
 */

import { useGraphStore, resetGraphStoreForTests, setGraphViewIdForTests } from '@/graph/graph_store'
import { registerGraph } from '@/graph/utils/graph_registry'
import { commitGraphs, loadGraph } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'

import type { GraphData, GraphId, NodeId, OperationBatch, ValidationResult } from '@my-project/graph-engine'
import type { GraphCommitContext } from '@/graph/graph_store'

/** 构造一张未落盘的空根图。 */
function emptyRootGraph(id: GraphId, title: string): GraphData {
    return {
        id,
        kind: 'root',
        title,
        nodes: [],
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}

describe('graph_store loadGraphToView 错误出口（08.2）', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('loadGraphToView 不再注册图：图未预注册时 graphView 为 null', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        const store = useGraphStore()

        const loaded = await store.loadGraphToView(golden.id)

        expect(loaded).toBe(true)
        // 注册由 registerAllGraphs 负责，loadGraphToView 仅切换视图
        expect(store.graphRegistry.has(golden.id)).toBe(false)
        expect(store.graphView).toBeNull()
    })

    test('missing：静默返回 false，无任何状态写入', async () => {
        const store = useGraphStore()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        // 预置 sentinel：证明 missing 路径既不写也不清 lastValidationResult（validation 通道与图状态均不被触碰）
        store.lastValidationResult = { valid: false, issues: [] }

        const loaded = await store.loadGraphToView('graph-nonexistent' as GraphId)

        expect(loaded).toBe(false)
        expect(store.lastValidationResult).toEqual({ valid: false, issues: [] })
        expect(store.graphView).toBeNull()
        expect(store.graphPath).toEqual([])
        expect(warnSpy).not.toHaveBeenCalled()
    })

    test('corrupted：返回 false，不写 lastValidationResult，入开发者通道（含 code 与 targetId）', async () => {
        await medium.writeBatchAtomically([{ key: 'graph:graph-corrupt', value: 'not-valid-json{{{' }], [])
        const store = useGraphStore()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        // 预置 sentinel：证明 corrupted 路径不覆盖 lastValidationResult（08.1 前此处会写 LOAD_FAILED）
        store.lastValidationResult = { valid: false, issues: [] }

        const loaded = await store.loadGraphToView('graph-corrupt' as GraphId)

        expect(loaded).toBe(false)
        expect(store.lastValidationResult).toEqual({ valid: false, issues: [] })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[data-integrity]'))
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('CORRUPTED_GRAPH'))
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('graph-corrupt'))
    })

    test('祖先链断裂：图加载成功返回 true，不再走开发者通道，且回溯在断裂处终止', async () => {
        // 子图的父图不存在 → buildGraphPath 回溯在子图处中断
        await commitGraphs({
            upserts: [
                {
                    id: 'graph-broken-sub' as GraphId,
                    kind: 'subgraph',
                    title: '断裂子图',
                    parentGraphId: 'graph-missing-parent' as GraphId,
                    ownerNodeId: 'node-x' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
            ],
            deletes: [],
        })
        const store = useGraphStore()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

        const loaded = await store.loadGraphToView('graph-broken-sub' as GraphId)

        expect(loaded).toBe(true)
        expect(store.lastValidationResult).toBeNull()
        // 报告归引擎注册表不变量：buildGraphPath 不再产出开发者通道输出
        expect(warnSpy).not.toHaveBeenCalled()
        // 回溯在断裂处终止：path 只到断裂子图（不死循环）
        expect(store.graphPath).toEqual(['graph-broken-sub'])
    })

    test('环检测：parentGraphId 链成环（A→B→A）不死循环，回溯在环入口终止', async () => {
        // 构造成环的持久化数据：A.parentGraphId = B，B.parentGraphId = A
        await commitGraphs({
            upserts: [
                {
                    id: 'graph-cyc-a' as GraphId,
                    kind: 'subgraph',
                    title: '环图 A',
                    parentGraphId: 'graph-cyc-b' as GraphId,
                    ownerNodeId: 'node-a' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
                {
                    id: 'graph-cyc-b' as GraphId,
                    kind: 'subgraph',
                    title: '环图 B',
                    parentGraphId: 'graph-cyc-a' as GraphId,
                    ownerNodeId: 'node-b' as NodeId,
                    nodes: [],
                    edges: [],
                    cognitiveState: { foldedDependencies: [] },
                },
            ],
            deletes: [],
        })
        const store = useGraphStore()
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

        // 加载 A 触发 buildGraphPath：A → B → 回溯到 A 时命中 visited，终止
        const loaded = await store.loadGraphToView('graph-cyc-a' as GraphId)

        expect(loaded).toBe(true)
        expect(store.lastValidationResult).toBeNull()
        // 报告归引擎注册表不变量：buildGraphPath 不再产出开发者通道输出
        expect(warnSpy).not.toHaveBeenCalled()
        // visited 终止环：path = [环入口 cyc-b, cyc-a]，调用正常返回（未死循环）
        expect(store.graphPath).toEqual(['graph-cyc-b', 'graph-cyc-a'])
    })

    test('落盘失败：内存注册表不前进、storageError 置位、返回 STORAGE_WRITE_FAILED', async () => {
        const store = useGraphStore()
        const graph: GraphData = {
            id: 'graph-write-fail' as GraphId,
            kind: 'root',
            title: '写失败图',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        registerGraph(store.graphRegistry, graph)
        vi.spyOn(medium, 'writeBatchAtomically').mockResolvedValue({ ok: false, reason: 'quota-exceeded' })

        const { validation } = await store.commitBatchToGraphs([
            {
                kind: 'inGraph',
                graph,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-fail' as NodeId,
                            graphId: graph.id,
                            label: '写失败节点',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])

        // 返回失败信号（供工具 handler 中止收尾），真实错误走 storageError 独立通道
        expect(validation.valid).toBe(false)
        expect(validation.issues.some((issue) => issue.code === 'STORAGE_WRITE_FAILED')).toBe(true)
        expect(store.storageError?.reason).toBe('quota-exceeded')
        expect(store.lastValidationResult).toBeNull()
        // 内存不前进：注册表未替换、日志未追加
        expect(store.graphRegistry.get('graph-write-fail' as GraphId)!.nodes).toHaveLength(0)
        expect(store.operationLog.entries).toHaveLength(0)
    })
})

describe('base 校验守卫（乐观模型 base case）', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    /** base 校验失败结果（模拟引擎注册表体检失败）。 */
    function baseFailure(): ValidationResult {
        return {
            valid: false,
            issues: [
                {
                    severity: 'error',
                    code: 'GRAPH_ROOT_UNRESOLVABLE',
                    message: '注册表体检失败',
                    targetType: 'graph',
                    targetId: 'graph-base',
                },
            ],
        }
    }

    /** 注册一张空根图，返回 store 与图。 */
    function registerBaseGraph() {
        const store = useGraphStore()
        const graph: GraphData = {
            id: 'graph-base' as GraphId,
            kind: 'root',
            title: 'base 图',
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        registerGraph(store.graphRegistry, graph)
        return { store, graph }
    }

    test('baseValidationResult === null 时写入正常（守卫不误伤）', async () => {
        const { store, graph } = registerBaseGraph()
        expect(store.baseValidationResult).toBeNull()

        const { validation } = await store.commitBatchToGraphs([
            {
                kind: 'inGraph',
                graph,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-ok' as NodeId,
                            graphId: graph.id,
                            label: '正常节点',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])

        expect(validation.valid).toBe(true)
        expect(store.graphRegistry.get('graph-base' as GraphId)!.nodes).toHaveLength(1)
        expect(store.operationLog.entries).toHaveLength(1)
    })

    test('baseValidationResult !== null 时 commitBatchToGraphs 拒绝写入：注册表 / 持久化 / 日志均不变', async () => {
        const { store, graph } = registerBaseGraph()
        const failure = baseFailure()
        store.baseValidationResult = failure

        const { validation } = await store.commitBatchToGraphs([
            {
                kind: 'inGraph',
                graph,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-blocked' as NodeId,
                            graphId: graph.id,
                            label: '被拒节点',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])

        // 回放 base 校验结果，归因指向既有坏数据
        expect(validation).toEqual(failure)
        expect(store.lastValidationResult).toEqual(failure)
        // 注册表 / 持久化 / 日志均不变
        expect(store.graphRegistry.get('graph-base' as GraphId)!.nodes).toHaveLength(0)
        expect((await loadGraph('graph-base' as GraphId)).ok).toBe(false)
        expect(store.operationLog.entries).toHaveLength(0)
    })

    test('base 校验失败阻断 undo / redo 重放批', async () => {
        const { store, graph } = registerBaseGraph()
        const failure = baseFailure()

        // 正常提交一条日志
        await store.commitBatchToGraphs([
            {
                kind: 'inGraph',
                graph,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-1' as NodeId,
                            graphId: graph.id,
                            label: '节点1',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])
        expect(store.operationLog.cursor).toBe(0)

        // undo 被阻断：游标与注册表不变
        store.baseValidationResult = failure
        expect(await store.undo()).toBe(false)
        expect(store.operationLog.cursor).toBe(0)
        expect(store.graphRegistry.get('graph-base' as GraphId)!.nodes).toHaveLength(1)

        // 清 base 失败，正常 undo 建立 redoStack
        store.baseValidationResult = null
        expect(await store.undo()).toBe(true)
        expect(store.redoStack).toEqual([0])
        expect(store.graphRegistry.get('graph-base' as GraphId)!.nodes).toHaveLength(0)

        // redo 被阻断
        store.baseValidationResult = failure
        expect(await store.redo()).toBe(false)
        expect(store.operationLog.cursor).toBe(-1)
        expect(store.graphRegistry.get('graph-base' as GraphId)!.nodes).toHaveLength(0)
    })

    test('base 失败在视图切换时存活；base 成立后切图恢复清空', async () => {
        const store = useGraphStore()
        const failure = baseFailure()

        // 两张可加载根图：loadGraphToView 只切换视图，不要求预注册
        const first = emptyRootGraph('graph-view-a' as GraphId, '视图图 A')
        const second = emptyRootGraph('graph-view-b' as GraphId, '视图图 B')
        await commitGraphs({ upserts: [first, second], deletes: [] })

        store.baseValidationResult = failure
        store.lastValidationResult = failure

        expect(await store.loadGraphToView(first.id)).toBe(true)
        // base 失败是注册表级事实：切图不清空，且 baseValidationResult 不变
        expect(store.lastValidationResult).toEqual(failure)
        expect(store.baseValidationResult).toEqual(failure)

        // base 成立后，切图恢复清空 lastValidationResult（原行为不回归）
        store.baseValidationResult = null
        expect(await store.loadGraphToView(second.id)).toBe(true)
        expect(store.lastValidationResult).toBeNull()
    })
})

describe('四入口 in-flight 串行化（08.2c）', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    /** 构造「向目标图加一个节点」的单批操作。 */
    function addNodeBatch(graph: GraphData, nodeId: NodeId): OperationBatch[] {
        return [
            {
                kind: 'inGraph',
                graph,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({ id: nodeId, graphId: graph.id, label: nodeId, position: { x: 0, y: 0 } }),
                    },
                ],
            },
        ]
    }

    test('并发两次 commitBatchToGraphs 不丢失变更（后完成者不再覆盖先完成者）', async () => {
        const store = useGraphStore()
        const graphA = emptyRootGraph('graph-concurrent-a' as GraphId, '并发图 A')
        const graphB = emptyRootGraph('graph-concurrent-b' as GraphId, '并发图 B')
        registerGraph(store.graphRegistry, graphA)
        registerGraph(store.graphRegistry, graphB)

        // 交错构造：用可控 deferred 卡住第一次介质写入——若两次调用并发推进，
        // 第二次会在第一次落盘前读完旧 registry 快照并各自替换，最终只保留后完成者的变更
        const realWriteBatchAtomically = medium.writeBatchAtomically
        let releaseFirstWrite!: () => void
        const firstWriteGate = new Promise<void>((resolve) => {
            releaseFirstWrite = resolve
        })
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically').mockImplementationOnce(async (writes, removes) => {
            await firstWriteGate
            return realWriteBatchAtomically(writes, removes)
        })

        const first = store.commitBatchToGraphs(addNodeBatch(graphA, 'node-a' as NodeId))
        const second = store.commitBatchToGraphs(addNodeBatch(graphB, 'node-b' as NodeId))

        // 冲刷微任务：first 已进入介质写入（被 gate 卡住），second 仍在队列中等待
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(store.graphRegistry.get('graph-concurrent-a' as GraphId)!.nodes).toHaveLength(0)

        releaseFirstWrite()
        const [firstResult, secondResult] = await Promise.all([first, second])

        expect(firstResult.validation.valid).toBe(true)
        expect(secondResult.validation.valid).toBe(true)
        // 串行化后第二次基于第一次替换后的 registry 计算：两次变更都在最终注册表中
        expect(store.graphRegistry.get('graph-concurrent-a' as GraphId)!.nodes.map((node) => node.id)).toEqual([
            'node-a',
        ])
        expect(store.graphRegistry.get('graph-concurrent-b' as GraphId)!.nodes.map((node) => node.id)).toEqual([
            'node-b',
        ])
        expect(store.operationLog.entries).toHaveLength(2)
        expect(writeSpy).toHaveBeenCalledTimes(2)
    })
})

describe('commitBatchToGraphs 准时参数构造器', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    function addNodeBatch(graph: GraphData, nodeId: NodeId): OperationBatch[] {
        return [
            {
                kind: 'inGraph',
                graph,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({ id: nodeId, graphId: graph.id, label: nodeId, position: { x: 0, y: 0 } }),
                    },
                ],
            },
        ]
    }

    test('构造器入队前不执行，轮到后看到最新 context', async () => {
        const store = useGraphStore()
        const graph = emptyRootGraph('graph-builder-ctx' as GraphId, '构造器图')
        registerGraph(store.graphRegistry, graph)
        setGraphViewIdForTests(graph.id)
        store.graphPath = [graph.id]

        const realWriteBatchAtomically = medium.writeBatchAtomically
        let releaseFirstWrite!: () => void
        const firstWriteGate = new Promise<void>((resolve) => {
            releaseFirstWrite = resolve
        })
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically').mockImplementationOnce(async (writes, removes) => {
            await firstWriteGate
            return realWriteBatchAtomically(writes, removes)
        })

        const first = store.commitBatchToGraphs(addNodeBatch(graph, 'node-first' as NodeId))
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(writeSpy).toHaveBeenCalledTimes(1)

        const contexts: GraphCommitContext[] = []
        const second = store.commitBatchToGraphs((context) => {
            contexts.push(context)
            const latestGraph = context.graphRegistry.get(graph.id)!
            return { kind: 'commit', batches: addNodeBatch(latestGraph, 'node-second' as NodeId) }
        })

        // 第一次提交仍卡在介质写入：排在队列后的构造器尚未轮到执行
        expect(contexts).toHaveLength(0)

        releaseFirstWrite()
        const [firstResult, secondResult] = await Promise.all([first, second])

        expect(firstResult.outcome).toBe('committed')
        expect(secondResult.outcome).toBe('committed')
        expect(contexts).toHaveLength(1)
        const context = contexts[0]!
        expect(context.graphRegistry.get(graph.id)!.nodes.map((node) => node.id)).toEqual(['node-first'])
        expect(context.graphView!.nodes.map((node) => node.id)).toEqual(['node-first'])
        expect(context.graphPath).toEqual([graph.id])
        expect(store.graphRegistry.get(graph.id)!.nodes.map((node) => node.id)).toEqual(['node-first', 'node-second'])
    })

    test('skip：无任何副作用，返回 skipped', async () => {
        const store = useGraphStore()
        const graph = emptyRootGraph('graph-skip' as GraphId, '跳过图')
        registerGraph(store.graphRegistry, graph)
        const registryBefore = store.graphRegistry
        const sentinelValidation: ValidationResult = { valid: false, issues: [] }
        const sentinelStorageError = { reason: 'unknown' as const, message: '保持原样' }
        store.lastValidationResult = sentinelValidation
        store.storageError = sentinelStorageError
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically')

        const result = await store.commitBatchToGraphs(() => ({ kind: 'skip' }))

        expect(result).toEqual({ validation: { valid: true, issues: [] }, outcome: 'skipped' })
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.lastValidationResult).toBe(sentinelValidation)
        expect(store.storageError).toBe(sentinelStorageError)
        expect(store.operationLog.entries).toHaveLength(0)
        expect(writeSpy).not.toHaveBeenCalled()
    })

    test('reject：写 lastValidationResult，其余无副作用', async () => {
        const store = useGraphStore()
        const graph = emptyRootGraph('graph-reject' as GraphId, '拒绝图')
        registerGraph(store.graphRegistry, graph)
        const registryBefore = store.graphRegistry
        const sentinelStorageError = { reason: 'quota-exceeded' as const, message: '保持原样' }
        store.storageError = sentinelStorageError
        const failure: ValidationResult = {
            valid: false,
            issues: [
                {
                    severity: 'error',
                    code: 'BUILDER_REJECTED',
                    message: '构造器拒绝提交',
                    targetType: 'graph',
                },
            ],
        }
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically')

        const result = await store.commitBatchToGraphs(() => ({ kind: 'reject', validation: failure }))

        expect(result).toEqual({ validation: failure, outcome: 'rejected' })
        expect(store.lastValidationResult).toEqual(failure)
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.storageError).toBe(sentinelStorageError)
        expect(store.operationLog.entries).toHaveLength(0)
        expect(writeSpy).not.toHaveBeenCalled()
    })

    test('base 校验失败先于构造器：不执行构造器，返回 rejected', async () => {
        const store = useGraphStore()
        const failure: ValidationResult = {
            valid: false,
            issues: [
                {
                    severity: 'error',
                    code: 'GRAPH_ROOT_UNRESOLVABLE',
                    message: '注册表体检失败',
                    targetType: 'graph',
                },
            ],
        }
        store.baseValidationResult = failure
        let called = false

        const result = await store.commitBatchToGraphs(() => {
            called = true
            return { kind: 'skip' }
        })

        expect(called).toBe(false)
        expect(result).toEqual({ validation: failure, outcome: 'rejected' })
        expect(store.lastValidationResult).toEqual(failure)
    })

    test('构造器抛错：该调用 Promise 拒绝且队列继续执行', async () => {
        const store = useGraphStore()
        const graph = emptyRootGraph('graph-throw' as GraphId, '抛错图')
        registerGraph(store.graphRegistry, graph)

        const failing = store.commitBatchToGraphs(() => {
            throw new Error('构造器失败')
        })
        const failingHandled = expect(failing).rejects.toThrow('构造器失败')
        const following = store.commitBatchToGraphs(addNodeBatch(graph, 'node-after-throw' as NodeId))

        await failingHandled
        const followingResult = await following
        expect(followingResult.outcome).toBe('committed')
        expect(store.graphRegistry.get(graph.id)!.nodes.map((node) => node.id)).toEqual(['node-after-throw'])
    })

    test('过期预组装批被拒：BATCH_GRAPH_STALE，message 不暴露 ID', async () => {
        const store = useGraphStore()
        const currentGraph = emptyRootGraph('graph-stale' as GraphId, '最新图')
        registerGraph(store.graphRegistry, currentGraph)
        const registryBefore = store.graphRegistry
        const staleGraph = emptyRootGraph('graph-stale' as GraphId, '旧图')
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically')

        const result = await store.commitBatchToGraphs(addNodeBatch(staleGraph, 'node-stale' as NodeId))

        expect(result.outcome).toBe('rejected')
        expect(result.validation.valid).toBe(false)
        expect(result.validation.issues).toEqual([
            {
                severity: 'error',
                code: 'BATCH_GRAPH_STALE',
                message: '图数据已发生变化，请重试。',
                targetType: 'graph',
            },
        ])
        expect(result.validation.issues[0]!.message).not.toContain('graph-stale')
        expect(result.validation.issues[0]!.targetId).toBeUndefined()
        expect(store.lastValidationResult).toEqual(result.validation)
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.operationLog.entries).toHaveLength(0)
        expect(writeSpy).not.toHaveBeenCalled()
    })

    test('add_graph 后同批 inGraph：目标图入口不存在，放行', async () => {
        const store = useGraphStore()
        const newRoot = emptyRootGraph('graph-new-root' as GraphId, '新根图')

        const result = await store.commitBatchToGraphs([
            { kind: 'graphLevel', operations: [{ type: 'add_graph', graph: newRoot }] },
            {
                kind: 'inGraph',
                graph: newRoot,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-new' as NodeId,
                            graphId: newRoot.id,
                            label: '新节点',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])

        expect(result.outcome).toBe('committed')
        expect(store.graphRegistry.get(newRoot.id)!.nodes.map((node) => node.id)).toEqual(['node-new'])
    })

    test('update_graph + inGraph 混合批：被 update_graph 触达的图豁免过期校验', async () => {
        const store = useGraphStore()
        const currentGraph = emptyRootGraph('graph-mixed' as GraphId, '旧标题')
        registerGraph(store.graphRegistry, currentGraph)
        // 过期引用：与注册表当前条目不同对象，且不是同批 update_graph 写入的新图
        const staleSnapshot = emptyRootGraph('graph-mixed' as GraphId, '入口旧快照')
        const updatedGraph = emptyRootGraph('graph-mixed' as GraphId, '新标题')

        const result = await store.commitBatchToGraphs([
            { kind: 'graphLevel', operations: [{ type: 'update_graph', graph: updatedGraph }] },
            {
                kind: 'inGraph',
                graph: staleSnapshot, // 因同批 update_graph 触达该图而豁免过期校验
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-mixed' as NodeId,
                            graphId: currentGraph.id,
                            label: '混合节点',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])

        expect(result.outcome).toBe('committed')
        const finalGraph = store.graphRegistry.get(currentGraph.id)!
        expect(finalGraph.title).toBe('新标题')
        expect(finalGraph.nodes.map((node) => node.id)).toEqual(['node-mixed'])
    })

    test('同批多个同图 inGraph 批：各 graph 引用等于入口注册表条目时均通过', async () => {
        const store = useGraphStore()
        const graph = emptyRootGraph('graph-two-batches' as GraphId, '同图多批')
        registerGraph(store.graphRegistry, graph)

        const result = await store.commitBatchToGraphs([
            ...addNodeBatch(graph, 'node-a' as NodeId),
            ...addNodeBatch(graph, 'node-b' as NodeId),
        ])

        expect(result.outcome).toBe('committed')
        expect(store.graphRegistry.get(graph.id)!.nodes.map((node) => node.id)).toEqual(['node-a', 'node-b'])
    })
})

describe('根图标题唯一性中央兜底', () => {
    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('update_graph 将根图改成与已有根图重名：拒绝且不落盘 / 不替换注册表 / 不写日志', async () => {
        const store = useGraphStore()
        const rootA = emptyRootGraph('graph-title-a' as GraphId, '根图 A')
        const rootB = emptyRootGraph('graph-title-b' as GraphId, '根图 B')
        registerGraph(store.graphRegistry, rootA)
        registerGraph(store.graphRegistry, rootB)
        const registryBefore = store.graphRegistry
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically')

        const result = await store.commitBatchToGraphs([
            {
                kind: 'graphLevel',
                operations: [{ type: 'update_graph', graph: { ...rootA, title: rootB.title } }],
            },
        ])

        expect(result.outcome).toBe('rejected')
        expect(result.validation.valid).toBe(false)
        expect(result.validation.issues).toEqual([
            expect.objectContaining({
                severity: 'error',
                code: 'TITLE_DUPLICATE',
                targetType: 'graph',
                targetId: rootA.id,
            }),
        ])
        expect(store.lastValidationResult).toEqual(result.validation)
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.graphRegistry.get(rootA.id)!.title).toBe('根图 A')
        expect(store.operationLog.entries).toHaveLength(0)
        expect(store.storageError).toBeNull()
        expect(writeSpy).not.toHaveBeenCalled()
    })

    test('add_graph 新根图与已有根图重名：拒绝且不落盘', async () => {
        const store = useGraphStore()
        const existing = emptyRootGraph('graph-title-existing' as GraphId, '已有根图')
        registerGraph(store.graphRegistry, existing)
        const registryBefore = store.graphRegistry
        const newRoot = emptyRootGraph('graph-title-new' as GraphId, '已有根图')
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically')

        const result = await store.commitBatchToGraphs([
            { kind: 'graphLevel', operations: [{ type: 'add_graph', graph: newRoot }] },
        ])

        expect(result.outcome).toBe('rejected')
        expect(result.validation.issues[0]?.code).toBe('TITLE_DUPLICATE')
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.graphRegistry.has(newRoot.id)).toBe(false)
        expect(writeSpy).not.toHaveBeenCalled()
    })

    test('只检查本次触达的根图：无关旧重名数据不阻断编辑', async () => {
        const store = useGraphStore()
        const dirtyA = emptyRootGraph('graph-dirty-a' as GraphId, '旧重名')
        const dirtyB = emptyRootGraph('graph-dirty-b' as GraphId, '旧重名')
        const healthy = emptyRootGraph('graph-healthy' as GraphId, '健康图')
        registerGraph(store.graphRegistry, dirtyA)
        registerGraph(store.graphRegistry, dirtyB)
        registerGraph(store.graphRegistry, healthy)

        const result = await store.commitBatchToGraphs([
            {
                kind: 'inGraph',
                graph: healthy,
                operations: [
                    {
                        type: 'add_node',
                        node: createNode({
                            id: 'node-healthy' as NodeId,
                            graphId: healthy.id,
                            label: '健康节点',
                            position: { x: 0, y: 0 },
                        }),
                    },
                ],
            },
        ])

        expect(result.outcome).toBe('committed')
        expect(store.graphRegistry.get(healthy.id)!.nodes.map((node) => node.id)).toEqual(['node-healthy'])
    })

    test('undo 重放经 Direct 同样受标题兜底：重名时撤销失败且状态不变', async () => {
        const store = useGraphStore()
        const rootA = emptyRootGraph('graph-undo-a' as GraphId, '根图 A')
        const rootB = emptyRootGraph('graph-undo-b' as GraphId, '根图 B')
        registerGraph(store.graphRegistry, rootA)
        registerGraph(store.graphRegistry, rootB)
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically')

        // 第一次提交进日志：逆元把 A 改回“根图 A”
        const renameA = await store.commitBatchToGraphs([
            {
                kind: 'graphLevel',
                operations: [{ type: 'update_graph', graph: { ...rootA, title: '根图 C' } }],
            },
        ])
        expect(renameA.outcome).toBe('committed')
        // 不走日志把 B 改成与 A 旧标题同名（此时 A 是“根图 C”，不冲突）
        const renameB = await store.commitBatchToGraphs(
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: { ...rootB, title: '根图 A' } }],
                },
            ],
            { recordLog: false },
        )
        expect(renameB.outcome).toBe('committed')
        writeSpy.mockClear()

        // undo 重放 A 的逆元会与 B 重名：Direct 标题兜底拒绝
        expect(await store.undo()).toBe(false)
        expect(store.operationLog.cursor).toBe(0)
        expect(store.graphRegistry.get(rootA.id)!.title).toBe('根图 C')
        expect(store.lastValidationResult?.issues[0]?.code).toBe('TITLE_DUPLICATE')
        expect(store.storageError).toBeNull()
        expect(writeSpy).not.toHaveBeenCalled()
        expect(warnSpy).toHaveBeenCalled()
    })
})
