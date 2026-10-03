/**
 * coordination/import_export_graphs.test.ts
 *
 * 功能：
 *     exportGraphs 信封组装与失败传播、isSupportedExportEnvelope 格式判据、
 *     importGraphs 按 id upsert 与单事务回滚的单元测试。
 *     覆盖 format 版本号、graphs 内容与顺序、按 id 集合精确取图、
 *     missing / corrupted / unavailable 传播、空集合、信封真 / 假判据。
 *
 * 规则：
 *     1. 只测数据层，不涉及 store / DOM（本模块不依赖 Blob / URL）。
 *     2. corrupted 经介质直接写入非法 JSON 构造，绕过类别序列化。
 *     3. 事务回滚经真实介质 + 注入非法 key 构造（手法同 medium/indexed_db.test.ts）。
 */

import type { GraphData, GraphId } from '@my-project/graph-engine'

import { commitGraphs, exportGraphs, importGraphs, isSupportedExportEnvelope, loadGraph } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'

describe('exportGraphs', () => {
    beforeEach(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('信封形状：format === 1，graphs 内容与传入 id 顺序一致', async () => {
        const a = makeGraph('a', '图A')
        const b = makeGraph('b', '图B')
        await commitGraphs({ upserts: [a, b], deletes: [] })

        const result = await exportGraphs(['b', 'a'] as GraphId[])
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(result.value.format).toBe(1)
        expect(result.value.graphs).toEqual([b, a])
    })

    test('按 id 集合精确取图：不在集合内的图不进入信封', async () => {
        await commitGraphs({ upserts: [makeGraph('a', '图A'), makeGraph('b', '图B')], deletes: [] })

        const result = await exportGraphs(['a'] as GraphId[])
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(result.value.graphs.map((graph) => graph.id)).toEqual(['a'])
    })

    test('id 缺失 → missing（不静默跳过，不产出不完整信封）', async () => {
        await commitGraphs({ upserts: [makeGraph('a', '图A')], deletes: [] })

        expect(await exportGraphs(['a', 'ghost'] as GraphId[])).toEqual({ ok: false, reason: 'missing' })
    })

    test('数据损坏 → corrupted', async () => {
        await medium.writeBatchAtomically([{ key: 'graph:broken', value: 'not-valid-json{{{' }], [])

        expect(await exportGraphs(['broken'] as GraphId[])).toEqual({ ok: false, reason: 'corrupted' })
    })

    test('介质不可用 → unavailable', async () => {
        vi.spyOn(medium, 'readString').mockResolvedValue({ ok: false, reason: 'unavailable' })

        expect(await exportGraphs(['a'] as GraphId[])).toEqual({ ok: false, reason: 'unavailable' })
    })

    test('空 id 集合 → 空 graphs 信封', async () => {
        expect(await exportGraphs([])).toEqual({ ok: true, value: { format: 1, graphs: [] } })
    })
})

describe('isSupportedExportEnvelope', () => {
    test('合法信封（format === 1 且 graphs 为数组）→ true', () => {
        expect(isSupportedExportEnvelope({ format: 1, graphs: [] })).toBe(true)
    })

    test('含图的 graphs 数组也是合法信封 → true', () => {
        expect(isSupportedExportEnvelope({ format: 1, graphs: [makeGraph('a', '图A')] })).toBe(true)
    })

    test('null → false', () => {
        expect(isSupportedExportEnvelope(null)).toBe(false)
    })

    test('数组（非信封对象）→ false', () => {
        expect(isSupportedExportEnvelope([])).toBe(false)
    })

    test('format 不符 → false', () => {
        expect(isSupportedExportEnvelope({ format: 2, graphs: [] })).toBe(false)
    })

    test('graphs 非数组 → false', () => {
        expect(isSupportedExportEnvelope({ format: 1, graphs: {} })).toBe(false)
    })

    test('缺少 format / graphs 字段 → false', () => {
        expect(isSupportedExportEnvelope({ format: 1 })).toBe(false)
        expect(isSupportedExportEnvelope({ graphs: [] })).toBe(false)
    })

    test('基础类型 → false', () => {
        expect(isSupportedExportEnvelope('envelope')).toBe(false)
        expect(isSupportedExportEnvelope(1)).toBe(false)
    })
})

describe('importGraphs', () => {
    beforeEach(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('按 id upsert：同 id 覆盖为新值', async () => {
        await commitGraphs({ upserts: [makeGraph('a', '旧标题')], deletes: [] })

        const result = await importGraphs({ format: 1, graphs: [makeGraph('a', '新标题')] })
        expect(result).toEqual({ ok: true })

        const loaded = await loadGraph('a' as GraphId)
        expect(loaded.ok).toBe(true)
        if (loaded.ok) expect(loaded.value.title).toBe('新标题')
    })

    test('信封内多图一次写入（单事务）', async () => {
        const result = await importGraphs({
            format: 1,
            graphs: [makeGraph('a', '图A'), makeGraph('b', '图B')],
        })

        expect(result).toEqual({ ok: true })
        expect(await loadGraph('a' as GraphId)).toMatchObject({ ok: true })
        expect(await loadGraph('b' as GraphId)).toMatchObject({ ok: true })
    })

    test('单事务：批次内一条失败 → 新图均不落库，既有图不变', async () => {
        await commitGraphs({ upserts: [makeGraph('keep', '保留')], deletes: [] })

        // 注入非法 key 迫使真实事务 abort（手法同 medium/indexed_db.test.ts）
        const realWriteBatchAtomically = medium.writeBatchAtomically
        vi.spyOn(medium, 'writeBatchAtomically').mockImplementationOnce(async (writes, removes) =>
            realWriteBatchAtomically([...writes, { key: undefined as unknown as string, value: 'x' }], removes),
        )

        const result = await importGraphs({
            format: 1,
            graphs: [makeGraph('new-a', '新A'), makeGraph('new-b', '新B')],
        })

        expect(result).toEqual({ ok: false, reason: 'unknown' })
        expect(await loadGraph('new-a' as GraphId)).toEqual({ ok: false, reason: 'missing' })
        expect(await loadGraph('new-b' as GraphId)).toEqual({ ok: false, reason: 'missing' })
        const keep = await loadGraph('keep' as GraphId)
        expect(keep.ok).toBe(true)
        if (keep.ok) expect(keep.value.title).toBe('保留')
    })

    test('空 graphs 信封 → 空批次直接成功', async () => {
        expect(await importGraphs({ format: 1, graphs: [] })).toEqual({ ok: true })
    })
})

function makeGraph(id: string, title: string): GraphData {
    return {
        id: id as GraphId,
        kind: 'root',
        title,
        nodes: [],
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}
