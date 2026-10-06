/**
 * import_round_trip.test.ts
 *
 * 功能：
 *     信封导入的集成往返测试。覆盖「golden fixture → 导出信封 → 导入 → 注册 → validateRegistry 通过」
 *     与「含悬空引用的信封 → 被拒且库不变」两条端到端链路。
 *
 * 规则：
 *     1. 只测 Runtime 集成链路，不测引擎纯函数与持久化单测。
 *     2. 每用例清理两个介质（含 resetGraphStoreForTests）。
 */

import { validateRegistry } from '@my-project/graph-engine'
import type { GraphData, GraphId } from '@my-project/graph-engine'

import { commitGraphs, exportGraphs, listGraphIds, loadGraph } from '@/persistence'
import * as graphMedium from '@/persistence/medium/indexed_db'
import * as viewMedium from '@/persistence/medium/local_storage'
import { resetGraphStoreForTests, useGraphStore } from '@/graph/graph_store'
import { useGraphImport } from '@/graph/use-case/import_graphs'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'

describe('信封导入往返', () => {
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

    test('golden 导出信封 → 导入 → 注册 → validateRegistry 通过', async () => {
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })

        const treeIds = ['graph-golden', 'sub-golden', 'graph-silver', 'sub-silver'] as GraphId[]
        const exported = await exportGraphs(treeIds)
        expect(exported.ok).toBe(true)
        if (!exported.ok) return

        // 清空内存与磁盘：模拟从信封文件恢复
        resetGraphStoreForTests()
        await graphMedium.resetMediumForTests()

        const result = await useGraphImport().importGraphTree(makeFile(JSON.stringify(exported.value)))
        expect(result).toEqual({ ok: true })

        const store = useGraphStore()
        expect(validateRegistry(store.graphRegistry).valid).toBe(true)
        expect(store.graphRegistry.has('graph-golden' as GraphId)).toBe(true)
        expect(store.graphRegistry.has('sub-silver' as GraphId)).toBe(true)

        const listed = await listGraphIds()
        expect(listed.ok).toBe(true)
        if (listed.ok) expect(listed.value.sort()).toEqual([...treeIds].sort())
    })

    test('含悬空引用的信封 → 被拒且库不变', async () => {
        const preexisting = makeRootGraph('graph-preexisting', '既有图')
        await commitGraphs({ upserts: [preexisting], deletes: [] })
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

        const dangling: GraphData = {
            id: 'graph-dangling' as GraphId,
            kind: 'subgraph',
            title: '悬空子图',
            parentGraphId: 'graph-ghost' as GraphId,
            ownerNodeId: 'node-x' as never,
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        const result = await useGraphImport().importGraphTree(
            makeFile(JSON.stringify({ format: 1, graphs: [dangling] })),
        )

        expect(result).toEqual({ ok: false, reason: 'invalid-registry' })
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('REGISTRY_INVALID'))
        // 库不变：既有图仍在，悬空图未落库
        const listed = await listGraphIds()
        expect(listed.ok).toBe(true)
        if (listed.ok) expect(listed.value).toEqual(['graph-preexisting'])
        expect(await loadGraph('graph-dangling' as GraphId)).toEqual({ ok: false, reason: 'missing' })
    })
})

/** 用真实 File 承载信封文本（Blob.text 由 tests/setup.ts 补齐）。 */
function makeFile(content: string): File {
    return new File([content], 'envelope.json', { type: 'application/json' })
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
