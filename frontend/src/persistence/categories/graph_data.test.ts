/**
 * categories/graph_data.test.ts
 *
 * 功能：
 *     图数据类别 loadGraph 判别联合分支的单元测试。
 *     覆盖 missing / corrupted / ok 三分支的信号区分、介质不可用不静默、
 *     commitGraphs 的写 / 删路径与介质事务的真原子性（无半写态）。
 *
 * 规则：
 *     1. 只测图数据类别与批量提交，不涉及 store 状态。
 *     2. corrupted 分支经介质直接写入非法 JSON 构造——绕过类别序列化，模拟磁盘损坏。
 *     3. 介质不可用经 mock 介质枚举 / 底层存储访问构造。
 *     4. 真原子性用例经 mock 序列化器在批中注入一条非法 key 构造写入失败——
 *        断言同批已入队的 upsert 被事务回滚（P1 的半写态不再出现）。
 */

import type { GraphData, GraphId } from '@my-project/graph-engine'

import { commitGraphs, listGraphIds, listRootGraphIds, loadGraph } from '@/persistence'
import * as graphData from '@/persistence/categories/graph_data'
import * as medium from '@/persistence/medium/indexed_db'

describe('loadGraph 判别联合', () => {
    beforeEach(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(async () => {
        await medium.resetMediumForTests()
    })

    test('missing 分支：key 不存在 → { ok: false, reason: "missing" }', async () => {
        expect(await loadGraph('graph-nonexistent' as GraphId)).toEqual({ ok: false, reason: 'missing' })
    })

    test('corrupted 分支：key 存在但 JSON 非法 → { ok: false, reason: "corrupted" }', async () => {
        await medium.writeBatchAtomically([{ key: 'graph:graph-corrupt', value: 'not-valid-json{{{' }], [])

        expect(await loadGraph('graph-corrupt' as GraphId)).toEqual({ ok: false, reason: 'corrupted' })
    })

    test('ok 分支：合法数据 → { ok: true, value } 且与保存数据一致', async () => {
        const graph = makeGraph('graph-ok', '判别联合测试图')
        await commitGraphs({ upserts: [graph], deletes: [] })

        expect(await loadGraph('graph-ok' as GraphId)).toEqual({ ok: true, value: graph })
    })
})

describe('commitGraphs', () => {
    beforeEach(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('upserts 写入、deletes 删除，listGraphIds 随之可见 / 消失', async () => {
        const graph = makeGraph('graph-ok', '写删测试图')

        await commitGraphs({ upserts: [graph], deletes: [] })
        expect(await listGraphIds()).toEqual({ ok: true, value: ['graph-ok'] })

        await commitGraphs({ upserts: [], deletes: ['graph-ok' as GraphId] })
        expect(await loadGraph('graph-ok' as GraphId)).toEqual({ ok: false, reason: 'missing' })
    })

    test('介质写失败 → 原样回报失败（不吞异常、不改写为成功）', async () => {
        vi.spyOn(medium, 'writeBatchAtomically').mockResolvedValue({ ok: false, reason: 'quota-exceeded' })

        expect(await commitGraphs({ upserts: [makeGraph('graph-ok', '写失败图')], deletes: [] })).toEqual({
            ok: false,
            reason: 'quota-exceeded',
        })
    })

    test('真原子性：同批一条写入失败 → 整批 upserts / deletes 均不落库（无半写态）', async () => {
        const keep = makeGraph('graph-keep', '应被删除的旧图')
        await commitGraphs({ upserts: [keep], deletes: [] })

        // 经序列化器注入一条非法 key：put 同步抛 DataError → 单次事务 abort 回滚全部已入队写
        vi.spyOn(graphData, 'serializeGraphs').mockReturnValue([
            { key: 'graph:first', value: JSON.stringify(makeGraph('first', '第一条图')) },
            { key: undefined as unknown as string, value: JSON.stringify(makeGraph('second', '第二条图')) },
        ])

        const result = await commitGraphs({
            upserts: [makeGraph('first', '第一条图'), makeGraph('second', '第二条图')],
            deletes: ['graph-keep' as GraphId],
        })

        expect(result).toEqual({ ok: false, reason: 'unknown' })
        // 同批已入队的第一条 upsert 未落库，同批 delete 也未生效——旧值原样保留
        expect(await loadGraph('first' as GraphId)).toEqual({ ok: false, reason: 'missing' })
        expect(await loadGraph('second' as GraphId)).toEqual({ ok: false, reason: 'missing' })
        expect(await loadGraph('graph-keep' as GraphId)).toEqual({ ok: true, value: keep })
    })

    test('listRootGraphIds 只返回 kind === "root" 的图', async () => {
        const root = makeGraph('graph-root-test', '根图')
        const sub: GraphData = {
            id: 'graph-sub-test' as GraphId,
            kind: 'subgraph',
            title: '子图',
            parentGraphId: 'graph-root-test' as GraphId,
            nodes: [],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }

        await commitGraphs({ upserts: [root, sub], deletes: [] })

        expect(await listRootGraphIds()).toEqual({ ok: true, value: ['graph-root-test'] })
    })
})

describe('介质不可用不静默', () => {
    beforeEach(async () => {
        await medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    test('listGraphIds / listRootGraphIds：枚举失败向上报 unavailable，不冒充空结果', async () => {
        vi.spyOn(medium, 'listKeys').mockResolvedValue({ ok: false, reason: 'unavailable' })

        expect(await listGraphIds()).toEqual({ ok: false, reason: 'unavailable' })
        expect(await listRootGraphIds()).toEqual({ ok: false, reason: 'unavailable' })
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
