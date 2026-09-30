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

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { registerGraph } from '@/graph/utils/graph_registry'
import { commitGraphs, loadGraph } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'

import type { GraphData, GraphId, NodeId, OperationBatch, ValidationResult } from '@my-project/graph-engine'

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

    /** 构造一张空根图（不落盘；供 loadGraphToView 视图切换用例）。 */
    function createRootGraphForLoad(id: GraphId, title: string): GraphData {
        return {
            id,
            kind: 'root',
            title,
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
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
        const first = createRootGraphForLoad('graph-view-a' as GraphId, '视图图 A')
        const second = createRootGraphForLoad('graph-view-b' as GraphId, '视图图 B')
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

    /** 构造一张未落盘的空根图（供并发提交用例）。 */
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
