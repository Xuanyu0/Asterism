/**
 * indexed_db 介质级测试：读写枚举往返、resetMediumForTests、writeBatchAtomically 的原子性。
 */

import { listKeys, readString, resetMediumForTests, writeBatchAtomically } from './indexed_db'

test('readString 对不存在的 key 返回 missing', async () => {
    await resetMediumForTests()

    expect(await readString('absent')).toEqual({ ok: false, reason: 'missing' })
})

test('listKeys 枚举全部 key', async () => {
    await resetMediumForTests()

    await writeBatchAtomically(
        [
            { key: 'alpha', value: 'one' },
            { key: 'beta', value: 'two' },
        ],
        [],
    )

    const listed = await listKeys()
    expect(listed.ok).toBe(true)
    expect(listed.ok && [...listed.value].sort()).toEqual(['alpha', 'beta'])
})

test('resetMediumForTests 清空后读不到旧 key', async () => {
    await writeBatchAtomically([{ key: 'alpha', value: 'one' }], [])

    await resetMediumForTests()

    expect(await readString('alpha')).toEqual({ ok: false, reason: 'missing' })
    expect(await listKeys()).toEqual({ ok: true, value: [] })
})

test('writeBatchAtomically 一个事务内完成写入与删除', async () => {
    await resetMediumForTests()
    await writeBatchAtomically([{ key: 'obsolete', value: 'old' }], [])

    const result = await writeBatchAtomically(
        [
            { key: 'alpha', value: 'one' },
            { key: 'beta', value: 'two' },
        ],
        ['obsolete'],
    )

    expect(result).toEqual({ ok: true })
    expect(await readString('alpha')).toEqual({ ok: true, value: 'one' })
    expect(await readString('beta')).toEqual({ ok: true, value: 'two' })
    expect(await readString('obsolete')).toEqual({ ok: false, reason: 'missing' })
})

test('writeBatchAtomically 空输入直接成功', async () => {
    await resetMediumForTests()

    expect(await writeBatchAtomically([], [])).toEqual({ ok: true })
})

test('writeBatchAtomically 批次内一条写入失败时整体回滚', async () => {
    await resetMediumForTests()
    await writeBatchAtomically([{ key: 'keep', value: 'old' }], [])

    const result = await writeBatchAtomically(
        [
            { key: 'first', value: 'value' },
            // 非法 key：put 同步抛 DataError → 事务 abort
            { key: undefined as unknown as string, value: 'value' },
        ],
        ['keep'],
    )

    expect(result).toEqual({ ok: false, reason: 'unknown' })
    // 同批次其它 key 未落库，同批次的删除也未生效——旧值原样保留
    expect(await readString('first')).toEqual({ ok: false, reason: 'missing' })
    expect(await readString('keep')).toEqual({ ok: true, value: 'old' })
})

test('打开库失败不缓存连接：下一次调用可自愈', async () => {
    // 用 mock 替换 idb.openDB 才能让连接以 Promise reject 的方式失败（openDB 内部是同步调用全局，
    // 直接打坏全局只会同步抛出，命中不了 connect 缓存的失败路径）
    const actualIdb = await vi.importActual<typeof import('idb')>('idb')
    const openDB = vi.fn(actualIdb.openDB)
    openDB.mockRejectedValueOnce(new DOMException('打不开库', 'InvalidStateError'))

    vi.doMock('idb', () => ({ ...actualIdb, openDB }))
    vi.resetModules()

    try {
        // 全新模块实例：此刻尚无已建立的连接
        const medium = await import('./indexed_db')

        // 第一次打开失败 → 归 unavailable
        expect(await medium.readString('self-heal')).toEqual({ ok: false, reason: 'unavailable' })

        // 失败未被缓存：第二次调用重新尝试打开并成功
        expect(await medium.writeBatchAtomically([{ key: 'self-heal', value: 'ok' }], [])).toEqual({ ok: true })
        expect(await medium.readString('self-heal')).toEqual({ ok: true, value: 'ok' })
    } finally {
        vi.doUnmock('idb')
        vi.resetModules()
    }
})
