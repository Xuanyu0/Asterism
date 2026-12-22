/**
 * use-case/import_graphs.test.ts
 *
 * 功能：
 *     导入用例层 importGraphTree / inspectImportFile 的单元测试。
 *     覆盖读文件失败、JSON 解析失败、信封判据不通过、结构守卫（R1，含重复 id 拒绝）、候选校验拒绝（库不变）、
 *     介质写入失败、三条后置条件（R2，含后置条件 2 的值等价比较 E-13a/E-13b 与队列内异常不穿透并经开发者通道报告）、
 *     导入与 store 写入的串行化、只读预检的冲突检测与完全无副作用（E-24）、以及成功路径（重注册 + 复核通过）。
 *
 * 规则：
 *     1. 校验前置是核心行为：invalid-envelope / invalid-registry 均断言库中无新增。
 *     2. Blob.text 由 tests/setup.ts 补齐：真实 File 走 file.text()；unreadable-file 用带 reject text 的替身。
 *     3. 每用例清理两个介质（含 resetGraphStoreForTests）。
 */

import { validateRegistry } from '@my-project/graph-engine'
import type { GraphData, GraphId, NodeId, OperationBatch } from '@my-project/graph-engine'

import { commitGraphs, exportGraphs, listGraphIds, loadGraph } from '@/persistence'
import * as graphMedium from '@/persistence/medium/indexed_db'
import * as viewMedium from '@/persistence/medium/local_storage'
import { resetGraphStoreForTests, useGraphStore, type StorageError } from '@/graph/graph_store'
import { registerGraph } from '@/graph/utils/graph_registry'
import { createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'

import { useLifecycle } from './useLifecycle'
import { useGraphImport, type ImportFailureReason } from './import_graphs'

describe('useGraphImport', () => {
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

    test('文件读取失败 → unreadable-file', async () => {
        const unreadable = { text: () => Promise.reject(new Error('读取失败')) } as unknown as File

        expect(await useGraphImport().importGraphTree(unreadable)).toEqual({ ok: false, reason: 'unreadable-file' })
    })

    test('文件内容非合法 JSON → malformed-json', async () => {
        expect(await useGraphImport().importGraphTree(makeFile('{ 不是 JSON'))).toEqual({
            ok: false,
            reason: 'malformed-json',
        })
    })

    test('JSON 合法但不符合信封契约 → invalid-envelope，不写库', async () => {
        const file = makeFile(JSON.stringify({ format: 99, graphs: [] }))

        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: false, reason: 'invalid-envelope' })
        expect(await listGraphIds()).toEqual({ ok: true, value: [] })
    })

    test('R1 结构守卫：畸形载荷一律 invalid-envelope、不抛异常、介质与注册表无变化', async () => {
        const malformedPayloads: unknown[][] = [
            [null],
            [42],
            [{}],
            [{ id: '' }],
            [{ id: 42 }],
            [{ id: 'x' }],
            [{ id: 'x', title: 42 }],
            [{ id: 'x', kind: 'root', title: null }],
            [{ id: 'x', kind: 'root', title: 'x', nodes: null, edges: [], cognitiveState: { foldedDependencies: [] } }],
        ]

        const store = useGraphStore()
        for (const graphs of malformedPayloads) {
            const file = makeFile(JSON.stringify({ format: 1, graphs }))
            expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: false, reason: 'invalid-envelope' })
            // 预检同样不抛异常，失败只以返回值表达
            expect(await useGraphImport().inspectImportFile(file)).toEqual({
                parsedResult: false,
                reason: 'invalid-envelope',
            })
            // 注册表未被污染：尤其不得出现 undefined / 数字键
            expect(store.graphRegistry.size).toBe(0)
            expect(store.graphRegistry.has('undefined' as GraphId)).toBe(false)
            expect(store.graphRegistry.has(42 as unknown as GraphId)).toBe(false)
        }

        // 介质无变化：无任何 graph: 键（尤其不出现 graph:undefined / graph:42）
        expect(await listGraphIds()).toEqual({ ok: true, value: [] })
    })

    test('R1 重复 id 拒绝：内容不同与内容全同的重复 id 信封均 invalid-envelope、不写库', async () => {
        const store = useGraphStore()
        const duplicateIdPayloads: unknown[][] = [
            // 内容不同：同一 id 两次，标题不同
            [makeRootGraph('graph-dup', '先到'), makeRootGraph('graph-dup', '后到')],
            // 内容全同：同一 id 两次，字节级相同
            [makeRootGraph('graph-dup', '全同'), makeRootGraph('graph-dup', '全同')],
        ]

        for (const graphs of duplicateIdPayloads) {
            const file = makeFile(JSON.stringify({ format: 1, graphs }))
            expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: false, reason: 'invalid-envelope' })
            // 拒绝发生在写库前：注册表未被污染
            expect(store.graphRegistry.size).toBe(0)
        }

        // 介质无变化：未写入任何 graph: 键
        expect(await listGraphIds()).toEqual({ ok: true, value: [] })
    })

    test('候选校验不通过 → invalid-registry：拒绝导入、库不变、注册表不变、响亮报告', async () => {
        const preexisting = makeRootGraph('graph-preexisting', '既有图')
        await commitGraphs({ upserts: [preexisting], deletes: [] })
        // 不调用 registerAllGraphs：内存注册表为空，叠加信封后仍不含其父图 → 候选必违规
        const store = useGraphStore()
        const registryBefore = store.graphRegistry
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeDanglingSubgraph()] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'invalid-registry' })
        // 校验结果写入既有校验通道 + 开发者通道响亮报告
        expect(store.lastValidationResult?.valid).toBe(false)
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'GRAPH_ROOT_UNRESOLVABLE')).toBe(true)
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[data-integrity]'))
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('REGISTRY_INVALID'))
        // 注册表未替换、未含信封内图
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.graphRegistry.has('graph-dangling' as GraphId)).toBe(false)
        // 磁盘不变：既有图仍在，悬空图未落库
        expect(await loadGraph('graph-preexisting' as GraphId)).toMatchObject({ ok: true })
        expect(await loadGraph('graph-dangling' as GraphId)).toEqual({ ok: false, reason: 'missing' })
    })

    test('介质写入失败 → storage-failed（后置条件 1）：storageError 置位、库不变', async () => {
        vi.spyOn(graphMedium, 'writeBatchAtomically').mockResolvedValue({ ok: false, reason: 'quota-exceeded' })
        const store = useGraphStore()

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-ok', '可导入图')] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'storage-failed' })
        expect(store.storageError?.reason).toBe('quota-exceeded')
        expect(store.storageError?.message).toContain('存储空间不足')
        expect(await loadGraph('graph-ok' as GraphId)).toEqual({ ok: false, reason: 'missing' })
    })

    test('后置条件 2 不成立（重注册枚举失败 → 内存缺图）→ storage-failed，不得 ok:true', async () => {
        // 枚举失败：写库成功但 registerAllGraphs early return → 内存缺导入图
        vi.spyOn(graphMedium, 'listKeys').mockResolvedValue({ ok: false, reason: 'unavailable' })
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const store = useGraphStore()

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-imported', '导入图')] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'storage-failed' })
        expect(store.storageError).not.toBeNull()
        // 后置条件 2 是「内存未跟上」，不是「写库失败」：磁盘确实写入了
        expect(await loadGraph('graph-imported' as GraphId)).toMatchObject({ ok: true })
        expect(store.graphRegistry.has('graph-imported' as GraphId)).toBe(false)
    })

    test('后置条件 3 不成立（复核失败）→ storage-failed 且 baseValidationResult 已置位', async () => {
        // 磁盘预置一张内存未注册的悬空子图：候选校验看不到它，写库后 registerAllGraphs 把它读进注册表 → 复核必失败
        await commitGraphs({ upserts: [makeDanglingSubgraph()], deletes: [] })
        const store = useGraphStore()
        vi.spyOn(console, 'error').mockImplementation(() => {})

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-imported', '导入图')] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'storage-failed' })
        expect(store.storageError).not.toBeNull()
        // 如实登记：复核失败已使 base 置位（应用进入只读），不掩盖
        expect(store.baseValidationResult).not.toBeNull()
        expect(store.baseValidationResult?.issues.some((issue) => issue.code === 'GRAPH_ROOT_UNRESOLVABLE')).toBe(true)
    })

    test('E-13a：单键回读失败（corrupted）+ 预存 id → 值等价比较生效 → storage-failed', async () => {
        // 预存 id：内存与磁盘各有旧值
        const store = useGraphStore()
        const oldGraph = makeRootGraph('graph-x', '旧标题')
        registerGraph(store.graphRegistry, oldGraph)
        await commitGraphs({ upserts: [oldGraph], deletes: [] })

        // 单键回读失败：写库成功，但重注册读回损坏 JSON（loadGraph 判 corrupted）→ 内存保留旧值
        const readSpy = vi.spyOn(graphMedium, 'readString').mockResolvedValue({ ok: true, value: 'not-valid-json{{{' })
        vi.spyOn(console, 'warn').mockImplementation(() => {})

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-x', '新标题')] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'storage-failed' })
        expect(store.storageError).not.toBeNull()
        // 内存旧值 / 磁盘新值：只验存在性（has）会漏过这一分叉
        expect(store.graphRegistry.get('graph-x' as GraphId)!.title).toBe('旧标题')

        readSpy.mockRestore()
        const persisted = await loadGraph('graph-x' as GraphId)
        expect(persisted.ok && persisted.value.title).toBe('新标题')
    })

    test('E-13b：listKeys 枚举失败 + 覆盖写 → 值等价比较生效 → storage-failed', async () => {
        const store = useGraphStore()
        const oldGraph = makeRootGraph('graph-x', '旧标题')
        registerGraph(store.graphRegistry, oldGraph)
        await commitGraphs({ upserts: [oldGraph], deletes: [] })

        // 枚举失败：写库成功，但重注册 early return → 内存保留旧值
        vi.spyOn(graphMedium, 'listKeys').mockResolvedValue({ ok: false, reason: 'unavailable' })
        vi.spyOn(console, 'warn').mockImplementation(() => {})

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-x', '新标题')] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'storage-failed' })
        expect(store.storageError).not.toBeNull()
        expect(store.graphRegistry.get('graph-x' as GraphId)!.title).toBe('旧标题')
        // 磁盘确已是新值（读单键不经 listKeys）
        const persisted = await loadGraph('graph-x' as GraphId)
        expect(persisted.ok && persisted.value.title).toBe('新标题')
    })

    test('队列内异常不穿透且经开发者通道报告：既存畸形图令复核抛 TypeError → storage-failed', async () => {
        // 介质预置「JSON 可解析但形状畸形」的既存图（nodes:null）：重注册读入后，复核遍历抛 TypeError
        const malformed = {
            id: 'graph-malformed' as GraphId,
            kind: 'root',
            title: '畸形图',
            nodes: null,
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        await graphMedium.writeBatchAtomically([{ key: 'graph:graph-malformed', value: JSON.stringify(malformed) }], [])
        const store = useGraphStore()
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-imported', '导入图')] }))
        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'storage-failed' })
        expect(store.storageError).not.toBeNull()
        // 不再完全静默：经既有开发者通道报告一次，且承载异常对象
        expect(errorSpy).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[data-integrity]'), expect.any(Error))
        // 导入图确已写库：异常发生在重注册后的复核，不是写库失败
        expect(await loadGraph('graph-imported' as GraphId)).toMatchObject({ ok: true })
    })

    test('R2 串行化：导入飞行期间 store 写入排队，二者不交错、导入后内存与磁盘一致', async () => {
        const store = useGraphStore()
        const graphA = makeRootGraph('graph-a', '图 A')
        registerGraph(store.graphRegistry, graphA)

        // 用可控 deferred 卡住导入的介质写入；若 store 写入与导入交错，它会在导入注册表替换前读到旧快照
        const realWriteBatchAtomically = graphMedium.writeBatchAtomically
        let signalWriteReached!: () => void
        const writeReached = new Promise<void>((resolve) => {
            signalWriteReached = resolve
        })
        let releaseImportWrite!: () => void
        const importWriteGate = new Promise<void>((resolve) => {
            releaseImportWrite = resolve
        })
        const writeSpy = vi
            .spyOn(graphMedium, 'writeBatchAtomically')
            .mockImplementationOnce(async (writes, removes) => {
                signalWriteReached()
                await importWriteGate
                return realWriteBatchAtomically(writes, removes)
            })

        const importPromise = useGraphImport().importGraphTree(
            makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-imported', '导入图')] })),
        )

        // 导入已进入写库并被 gate 卡住 → 持有串行权
        await writeReached

        const storeWritePromise = store.commitBatchToGraphs(addNodeBatch(graphA, 'node-a' as NodeId))
        await new Promise((resolve) => setTimeout(resolve, 0))

        // store 写入被挡在队列外：介质只被导入写一次，graph-a 尚未变更
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(store.graphRegistry.get('graph-a' as GraphId)!.nodes).toHaveLength(0)

        releaseImportWrite()
        const [importResult, storeWriteResult] = await Promise.all([importPromise, storeWritePromise])

        expect(importResult).toEqual({ ok: true })
        expect(storeWriteResult.validation.valid).toBe(true)
        // 导入后内存与磁盘一致：导入图在册、graph-a 的节点变更已落盘
        expect(store.graphRegistry.has('graph-imported' as GraphId)).toBe(true)
        expect(store.graphRegistry.get('graph-a' as GraphId)!.nodes.map((node) => node.id)).toEqual(['node-a'])
        expect(await loadGraph('graph-imported' as GraphId)).toMatchObject({ ok: true })
        const persistedA = await loadGraph('graph-a' as GraphId)
        expect(persistedA.ok && persistedA.value.nodes.map((node) => node.id)).toEqual(['node-a'])
    })

    test('合法信封：单事务入库 → 重注册 → 复核通过', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })

        const treeIds = ['graph-golden', 'sub-golden', 'graph-silver', 'sub-silver'] as GraphId[]
        const exported = await exportGraphs(treeIds)
        expect(exported.ok).toBe(true)
        if (!exported.ok) return

        // 清空内存与磁盘：模拟「另一次会话拿到信封文件」
        resetGraphStoreForTests()
        await graphMedium.resetMediumForTests()

        const lifecycle = useLifecycle()
        const registerSpy = vi.spyOn(lifecycle, 'registerAllGraphs')
        const validateSpy = vi.spyOn(lifecycle, 'validateRegistryOnStartup')

        const result = await useGraphImport().importGraphTree(makeFile(JSON.stringify(exported.value)))

        expect(result).toEqual({ ok: true })
        // 重注册已发生 + 防御性复核已执行
        expect(registerSpy).toHaveBeenCalledTimes(1)
        expect(validateSpy).toHaveBeenCalledTimes(1)

        const store = useGraphStore()
        expect(store.graphRegistry.has('graph-golden' as GraphId)).toBe(true)
        expect(store.graphRegistry.has('sub-silver' as GraphId)).toBe(true)
        expect(validateRegistry(store.graphRegistry).valid).toBe(true)
        // 落盘可见
        expect(await loadGraph('graph-golden' as GraphId)).toMatchObject({ ok: true })
    })

    test('R03 成功导入清空操作日志与 redo 栈：后续 undo 不用旧整图快照覆盖新数据', async () => {
        const store = useGraphStore()
        const oldGraph = makeRootGraph('graph-r03', '旧标题')
        await commitGraphs({ upserts: [oldGraph], deletes: [] })
        await useLifecycle().registerAllGraphs()
        expect(await store.loadGraphToView('graph-r03' as GraphId)).toBe(true)

        // 两条图级更名日志：第二条 undo 后形成可重做栈，cursor 仍指向第一条旧快照逆元
        await store.commitBatchToGraphs([
            {
                kind: 'graphLevel',
                operations: [{ type: 'update_graph', graph: makeRootGraph('graph-r03', '中间标题') }],
            },
        ])
        await store.commitBatchToGraphs([
            {
                kind: 'graphLevel',
                operations: [{ type: 'update_graph', graph: makeRootGraph('graph-r03', '重命名后标题') }],
            },
        ])
        expect(await store.undo()).toBe(true)
        expect(store.operationLog.cursor).toBe(0)
        expect(store.redoStack).toEqual([1])

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-r03', '导入标题')] }))
        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: true })

        expect(store.operationLog).toEqual({ entries: [], cursor: -1 })
        expect(store.redoStack).toEqual([])
        expect(store.graphView?.title).toBe('导入标题')

        // 旧历史若未清理：cursor 0 的 undo 会用重命名前旧快照整图替换导入结果
        expect(await store.undo()).toBe(false)
        expect(await store.redo()).toBe(false)
        expect(store.graphView?.title).toBe('导入标题')
        const persisted = await loadGraph('graph-r03' as GraphId)
        expect(persisted.ok && persisted.value.title).toBe('导入标题')
    })

    test('标题冲突未授权 → title-conflict + TITLE_DUPLICATE，磁盘与注册表不变', async () => {
        await seedPersistedGraphs(makeRootGraph('root-existing', 'C'))
        const store = useGraphStore()
        const registryBefore = store.graphRegistry
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('root-new', 'C')] }))

        const result = await useGraphImport().importGraphTree(file)

        expect(result).toEqual({ ok: false, reason: 'title-conflict' })
        expect(store.lastValidationResult?.valid).toBe(false)
        const duplicateIssue = store.lastValidationResult?.issues.find((issue) => issue.code === 'TITLE_DUPLICATE')
        expect(duplicateIssue?.targetId).toBe('root-new')
        expect(duplicateIssue?.message).toContain('C')
        expect(duplicateIssue?.message).not.toContain('root-new')
        expect(store.storageError).toBeNull()
        expect(store.graphRegistry).toBe(registryBefore)
        expect(store.graphRegistry.get('root-existing' as GraphId)?.title).toBe('C')
        expect(store.graphRegistry.has('root-new' as GraphId)).toBe(false)
        expect(await loadGraph('root-new' as GraphId)).toEqual({ ok: false, reason: 'missing' })
        const persistedExisting = await loadGraph('root-existing' as GraphId)
        expect(persistedExisting.ok && persistedExisting.value.title).toBe('C')
    })

    test('同 ID 覆盖新标题撞其他根图且未授权 → title-conflict，两图内存与磁盘不变', async () => {
        await seedPersistedGraphs(makeRootGraph('root-a', 'A'), makeRootGraph('root-b', 'B'))
        const store = useGraphStore()
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('root-a', 'B')] }))

        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: false, reason: 'title-conflict' })
        expect(store.lastValidationResult?.issues.some((issue) => issue.code === 'TITLE_DUPLICATE')).toBe(true)
        expect(store.graphRegistry.get('root-a' as GraphId)?.title).toBe('A')
        expect(store.graphRegistry.get('root-b' as GraphId)?.title).toBe('B')
        const persistedA = await loadGraph('root-a' as GraphId)
        expect(persistedA.ok && persistedA.value.title).toBe('A')
        const persistedB = await loadGraph('root-b' as GraphId)
        expect(persistedB.ok && persistedB.value.title).toBe('B')
    })

    test('标题冲突已授权改名 → 导入根图获后缀标题，已有根图不动，落库与注册表一致', async () => {
        await seedPersistedGraphs(makeRootGraph('root-existing', 'C'))
        const store = useGraphStore()
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('root-new', 'C')] }))

        const result = await useGraphImport().importGraphTree(file, { renameDuplicateTitles: true })

        expect(result).toEqual({ ok: true })
        expect(store.storageError).toBeNull()
        expect(store.graphRegistry.get('root-existing' as GraphId)?.title).toBe('C')
        expect(store.graphRegistry.get('root-new' as GraphId)?.title).toBe('C (2)')
        const persistedExisting = await loadGraph('root-existing' as GraphId)
        expect(persistedExisting.ok && persistedExisting.value.title).toBe('C')
        const persistedNew = await loadGraph('root-new' as GraphId)
        expect(persistedNew.ok && persistedNew.value.title).toBe('C (2)')
    })

    test('已授权改名：同一次导入的覆盖与信封内同名依次完成并获递增后缀', async () => {
        await seedPersistedGraphs(makeRootGraph('root-a', '旧题'), makeRootGraph('root-b', 'B'))
        const store = useGraphStore()
        const file = makeFile(
            JSON.stringify({
                format: 1,
                graphs: [makeRootGraph('root-a', 'B'), makeRootGraph('root-new', 'B')],
            }),
        )

        const result = await useGraphImport().importGraphTree(file, { renameDuplicateTitles: true })

        expect(result).toEqual({ ok: true })
        expect(store.graphRegistry.get('root-a' as GraphId)?.title).toBe('B (2)')
        expect(store.graphRegistry.get('root-new' as GraphId)?.title).toBe('B (3)')
        expect(store.graphRegistry.get('root-b' as GraphId)?.title).toBe('B')
        const persistedA = await loadGraph('root-a' as GraphId)
        expect(persistedA.ok && persistedA.value.title).toBe('B (2)')
        const persistedNew = await loadGraph('root-new' as GraphId)
        expect(persistedNew.ok && persistedNew.value.title).toBe('B (3)')
        const persistedB = await loadGraph('root-b' as GraphId)
        expect(persistedB.ok && persistedB.value.title).toBe('B')
    })

    test('同 ID 同标题覆盖带改名授权也不误改名', async () => {
        await seedPersistedGraphs(makeRootGraph('root-same', 'X'))
        const store = useGraphStore()
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('root-same', 'X')] }))

        const result = await useGraphImport().importGraphTree(file, { renameDuplicateTitles: true })

        expect(result).toEqual({ ok: true })
        expect(store.graphRegistry.get('root-same' as GraphId)?.title).toBe('X')
        const persisted = await loadGraph('root-same' as GraphId)
        expect(persisted.ok && persisted.value.title).toBe('X')
    })
})

describe('useGraphImport.inspectImportFile', () => {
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

    test('无冲突 → conflictedTitles 与 duplicateTitles 均为空', async () => {
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-new', '新图')] }))

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: [],
            duplicateTitles: [],
        })
    })

    test('根图 id 冲突 → 返回既有根图标题', async () => {
        registerGraph(useGraphStore().graphRegistry, makeRootGraph('graph-existing', '既有根图'))
        const file = makeFile(
            JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-existing', '信封里的新标题')] }),
        )

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: ['既有根图'],
            duplicateTitles: [],
        })
    })

    test('子图 id 冲突 → 返回其所属根图标题', async () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, makeRootGraph('graph-root', '根图甲'))
        registerGraph(store.graphRegistry, makeSubgraph('sub-x', '子图', 'graph-root'))
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeSubgraph('sub-x', '导入子图', 'graph-root')] }))

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: ['根图甲'],
            duplicateTitles: [],
        })
    })

    test('多个不同根图冲突 → 去重且不丢', async () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, makeRootGraph('root-a', '根图A'))
        registerGraph(store.graphRegistry, makeSubgraph('sub-a', '子图A', 'root-a'))
        registerGraph(store.graphRegistry, makeSubgraph('sub-a2', '子图A二', 'root-a'))
        registerGraph(store.graphRegistry, makeRootGraph('root-b', '根图B'))
        registerGraph(store.graphRegistry, makeSubgraph('sub-b', '子图B', 'root-b'))

        const file = makeFile(
            JSON.stringify({
                format: 1,
                graphs: [
                    makeSubgraph('sub-a', '导入子图A', 'root-a'),
                    makeSubgraph('sub-b', '导入子图B', 'root-b'),
                    // 同属根图 A 的另一个子图：映射后与 sub-a 同标题，须去重
                    makeSubgraph('sub-a2', '导入子图A二', 'root-a'),
                ],
            }),
        )

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: ['根图A', '根图B'],
            duplicateTitles: [],
        })
    })

    test('不同 ID 根图同名 → duplicateTitles 报原始标题，且预检无副作用', async () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, makeRootGraph('graph-existing', 'C'))
        const sentinelValidation = { valid: true, issues: [] }
        store.lastValidationResult = sentinelValidation
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('graph-new', 'C')] }))

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: [],
            duplicateTitles: ['C'],
        })
        expect(store.lastValidationResult).toBe(sentinelValidation)
        expect(store.storageError).toBeNull()
        expect(errorSpy).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    test('同 ID 覆盖后新标题撞其他根图 → 同时报覆盖与改名', async () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, makeRootGraph('root-a', 'A'))
        registerGraph(store.graphRegistry, makeRootGraph('root-b', 'B'))
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('root-a', 'B')] }))

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: ['A'],
            duplicateTitles: ['B'],
        })
    })

    test('信封内不同 ID 根图同名与已有根图重名 → duplicateTitles 按出现顺序去重', async () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, makeRootGraph('root-existing-a', 'A'))
        registerGraph(store.graphRegistry, makeRootGraph('root-existing-b', 'B'))
        const file = makeFile(
            JSON.stringify({
                format: 1,
                graphs: [
                    makeRootGraph('root-new-1', 'C'),
                    makeRootGraph('root-new-2', 'C'),
                    makeRootGraph('root-new-3', 'A'),
                    makeRootGraph('root-new-4', 'B'),
                    makeRootGraph('root-new-5', 'A'),
                ],
            }),
        )

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: [],
            duplicateTitles: ['C', 'A', 'B'],
        })
    })

    test('同 ID 同标题覆盖 → 仍报覆盖且不误报 duplicateTitles', async () => {
        const store = useGraphStore()
        registerGraph(store.graphRegistry, makeRootGraph('root-same', '同一标题'))
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeRootGraph('root-same', '同一标题')] }))

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: true,
            conflictedTitles: ['同一标题'],
            duplicateTitles: [],
        })
    })

    test('文件层面失败 → 与 importGraphTree 同一 reason（不写库）', async () => {
        const malformed = makeFile('{ 不是 JSON')
        expect(await useGraphImport().inspectImportFile(malformed)).toEqual({
            parsedResult: false,
            reason: 'malformed-json',
        })
        expect(await useGraphImport().importGraphTree(malformed)).toEqual({ ok: false, reason: 'malformed-json' })

        const badEnvelope = makeFile(JSON.stringify({ format: 99, graphs: [] }))
        expect(await useGraphImport().inspectImportFile(badEnvelope)).toEqual({
            parsedResult: false,
            reason: 'invalid-envelope',
        })
        expect(await useGraphImport().importGraphTree(badEnvelope)).toEqual({
            ok: false,
            reason: 'invalid-envelope',
        })

        const malformedPayload = makeFile(JSON.stringify({ format: 1, graphs: [{ id: 42 }] }))
        expect(await useGraphImport().inspectImportFile(malformedPayload)).toEqual({
            parsedResult: false,
            reason: 'invalid-envelope',
        })
        expect(await listGraphIds()).toEqual({ ok: true, value: [] })
    })

    test('候选校验不通过 → invalid-registry，且不写库', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeDanglingSubgraph()] }))

        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: false,
            reason: 'invalid-registry',
        })
        expect(await listGraphIds()).toEqual({ ok: true, value: [] })
    })

    test('E-24 完全无副作用：各类失败输入均不改 store 状态、无 console 报告', async () => {
        const store = useGraphStore()
        // 预置哨兵：用引用相等（toBe）区分「未变」与「被清空为 null」，断言才有意义
        const sentinelValidation = { valid: true, issues: [] }
        const sentinelStorage: StorageError = { reason: 'unknown', message: '哨兵存储错误' }
        store.lastValidationResult = sentinelValidation
        store.storageError = sentinelStorage
        store.baseValidationResult = sentinelValidation
        const beforeLast = store.lastValidationResult
        const beforeStorage = store.storageError
        const beforeBase = store.baseValidationResult

        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

        const failureCases: Array<{ file: File; reason: ImportFailureReason }> = [
            { file: makeUnreadableFile(), reason: 'unreadable-file' },
            { file: makeFile('{ 不是 JSON'), reason: 'malformed-json' },
            { file: makeFile(JSON.stringify({ format: 99, graphs: [] })), reason: 'invalid-envelope' },
            {
                file: makeFile(
                    JSON.stringify({
                        format: 1,
                        graphs: [makeRootGraph('graph-dup', '先到'), makeRootGraph('graph-dup', '后到')],
                    }),
                ),
                reason: 'invalid-envelope',
            },
            {
                file: makeFile(JSON.stringify({ format: 1, graphs: [makeDanglingSubgraph()] })),
                reason: 'invalid-registry',
            },
        ]

        for (const { file, reason } of failureCases) {
            expect(await useGraphImport().inspectImportFile(file)).toEqual({ parsedResult: false, reason })
            expect(store.lastValidationResult).toBe(beforeLast)
            expect(store.storageError).toBe(beforeStorage)
            expect(store.baseValidationResult).toBe(beforeBase)
        }

        expect(errorSpy).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
    })

    test('E-24 失败只在确认时上报：预检无信号，确认导入照常经既有通道上报一次', async () => {
        const store = useGraphStore()
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const file = makeFile(JSON.stringify({ format: 1, graphs: [makeDanglingSubgraph()] }))

        // 选文件（预检）：不产生任何用户可见信号
        expect(await useGraphImport().inspectImportFile(file)).toEqual({
            parsedResult: false,
            reason: 'invalid-registry',
        })
        expect(store.lastValidationResult).toBeNull()
        expect(store.storageError).toBeNull()
        expect(errorSpy).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()

        // 确认导入：照常写校验通道 + 开发者通道报告一次
        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: false, reason: 'invalid-registry' })
        expect(store.lastValidationResult?.valid).toBe(false)
        expect(errorSpy).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[data-integrity]'))
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('REGISTRY_INVALID'))
        expect(await listGraphIds()).toEqual({ ok: true, value: [] })
    })
})

/** 用真实 File 承载信封文本（Blob.text 由 tests/setup.ts 补齐）。 */
function makeFile(content: string): File {
    return new File([content], 'envelope.json', { type: 'application/json' })
}

/** 读取必失败的 File 替身（触发 unreadable-file）。 */
function makeUnreadableFile(): File {
    return { text: () => Promise.reject(new Error('读取失败')) } as unknown as File
}

function makeRootGraph(id: string, title: string): GraphData {
    return {
        id: id as GraphId,
        kind: 'root',
        title,
        nodes: [],
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}

function makeSubgraph(id: string, title: string, parentGraphId: string): GraphData {
    return {
        id: id as GraphId,
        kind: 'subgraph',
        title,
        parentGraphId: parentGraphId as GraphId,
        ownerNodeId: 'node-owner' as never,
        nodes: [],
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}

/** 悬空引用：子图父图不存在 → 注册表体检报 GRAPH_ROOT_UNRESOLVABLE。 */
function makeDanglingSubgraph(): GraphData {
    return {
        id: 'graph-dangling' as GraphId,
        kind: 'subgraph',
        title: '悬空子图',
        parentGraphId: 'graph-ghost' as GraphId,
        ownerNodeId: 'node-x' as never,
        nodes: [],
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}

/** 写入既有图并注册进内存，作为导入前的库与注册表基线。 */
async function seedPersistedGraphs(...graphs: GraphData[]): Promise<void> {
    await commitGraphs({ upserts: graphs, deletes: [] })
    await useLifecycle().registerAllGraphs()
}

/** 构造「向目标图加一个节点」的单批操作（串行化用例）。 */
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
