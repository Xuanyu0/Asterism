/**
 * IndexedDB 介质：按 key 存取字符串，与 medium 层既有介质同语义，但公开函数返回 Promise。
 *
 * @remarks
 * 用 `idb` 完成请求与事务的 Promise 化，本层只保留介质语义与结果翻译。
 * 本层只存取字符串，不解析数据、不认识数据类别（契约落点与 local_storage 介质相同）。
 * 连接策略为模块级复用同一条连接（只开一次、不再用完即关）：清库走 object store 的
 * `clear()`，不依赖重开连接，故复用连接不影响清库；悬挂连接只会阻塞版本升级 / 删库，本层不做这两件事。
 * 介质异常在这里翻译成结果 reason，上层只见到判别联合，不感知 DOMException。
 */

import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb'

import type { MediumReadResult, WriteFailureReason, WriteResult } from './local_storage'

// ── 常量与契约 ──

/** 数据库名：persistence 域共用一个 IndexedDB 库。 */
const DATABASE_NAME = 'asterism-persistence'

/** 数据库版本：object store 结构变化时递增，以触发 upgrade 建 store。 */
const DATABASE_VERSION = 1

/** object store 名：单一 key-value store，键值形态与既有介质对齐（key → string）。 */
const OBJECT_STORE_NAME = 'key-value'

/** 介质不可用（打不开库 / 被阻塞 / 版本变更 / 无 IndexedDB 全局）时的兜底结果；读、写、枚举三处共用。 */
const UNAVAILABLE_RESULT = { ok: false, reason: 'unavailable' } as const

// ── 公开 API（介质能力：3 个生产环境函数 + 1 个测试用途函数 + 1 个类型）──

/**
 * 读取 key 对应的字符串。
 *
 * @param key - 介质 key
 * @returns key 不存在为 missing；打不开库或读取失败为 unavailable。
 */
export async function readString(key: string): Promise<MediumReadResult> {
    try {
        const value = await (await connect()).get(OBJECT_STORE_NAME, key)
        return value === undefined ? { ok: false, reason: 'missing' } : { ok: true, value }
    } catch {
        return UNAVAILABLE_RESULT
    }
}

/**
 * 枚举结果。
 *
 * @remarks
 * 介质枚举遇异常时报 unavailable，**不降级为空列表**——空列表会把「读不到」伪装成「没有数据」。
 */
export type MediumListResult = { ok: true; value: string[] } | { ok: false; reason: 'unavailable' }

/**
 * 列出介质中全部 key。
 *
 * @remarks
 * 只返回 key，前缀方案由数据类别层解释。读取失败整体报 unavailable，不返回部分结果。
 */
export async function listKeys(): Promise<MediumListResult> {
    try {
        // schema 已把键类型定为 string，故本层只写入字符串 key 这一收窄无需断言
        const keys = await (await connect()).getAllKeys(OBJECT_STORE_NAME)
        return { ok: true, value: keys }
    } catch {
        return UNAVAILABLE_RESULT
    }
}

/**
 * 在单个 readwrite 事务内完成一批 put 与 delete：全成或全败。
 *
 * @remarks
 * 只接收 key / value 字符串，不认识数据类别。空输入直接成功，不开启事务。
 *
 * @param writes - 要写入的 key-value 对
 * @param removes - 要删除的 key
 * @returns 事务提交为 `{ ok: true }`；否则该批次的首个失败 reason。
 */
export function writeBatchAtomically(
    writes: { key: string; value: string }[],
    removes: string[],
): Promise<WriteResult> {
    if (writes.length === 0 && removes.length === 0) return Promise.resolve({ ok: true })

    return runWriteTransaction((tx) => {
        for (const write of writes) enqueueWrite(tx.store.put(write.value, write.key))
        for (const key of removes) enqueueWrite(tx.store.delete(key))
    })
}

/**
 * 清空全部介质 key，仅供测试隔离使用（生产路径不调用）。
 *
 * @remarks
 * 库打不开时抛出——测试隔离失败须吵闹，不能静默留下脏数据。
 */
export async function resetMediumForTests(): Promise<void> {
    let db: IDBPDatabase<MediumSchema>
    try {
        db = await connect()
    } catch {
        throw new Error('IndexedDB 介质不可用，无法清空测试数据')
    }

    await db.clear(OBJECT_STORE_NAME)
}

// ── 内部实现（私有：契约类型、连接状态、辅助函数）──

/** 本介质库的 schema：唯一 store 的键、值均为字符串。 */
type MediumSchema = Record<typeof OBJECT_STORE_NAME, { key: string; value: string }>

/** 写事务：单 store、readwrite 模式，run 在其上入队 put / delete。 */
type WriteTransaction = IDBPTransaction<MediumSchema, [typeof OBJECT_STORE_NAME], 'readwrite'>

/** 复用的数据库连接；打开策略见 connect。 */
let connection: Promise<IDBPDatabase<MediumSchema>> | undefined

/**
 * 取得数据库连接，首次调用时打开并缓存。
 *
 * @remarks
 * 无 `indexedDB` 全局（如未装测试替身的 jsdom）时归 unavailable——idb 的 openDB 会同步调用该全局，
 * 缺失时抛出的 TypeError 经 classifyWriteError 只会落到 unknown，与既有语义不符。
 * 打开失败不缓存：失败的 Promise 立即从缓存中清掉，下次调用重新尝试打开——否则一次失败会永久污染
 * 模块实例，此后每次调用都拿到同一个已 reject 的 Promise，只有刷新页面才能恢复；
 * 失败错误仍原样抛出，交由调用方按既有语义归类。
 */
function connect(): Promise<IDBPDatabase<MediumSchema>> {
    if (typeof indexedDB === 'undefined') {
        return Promise.reject(new DOMException('IndexedDB 不可用', 'InvalidStateError'))
    }

    if (!connection) {
        connection = openDB<MediumSchema>(DATABASE_NAME, DATABASE_VERSION, {
            upgrade: (db) => db.createObjectStore(OBJECT_STORE_NAME),
        }).catch((error) => {
            connection = undefined // 打开失败不缓存：允许后续调用重新尝试
            throw error // 原样抛出，交由调用方按既有语义归类
        })
    }
    return connection
}

/**
 * 在单个 readwrite 事务内执行 run 并等待提交。
 *
 * @remarks
 * run 内同步抛出（非法 key / 不可克隆值）时立即 abort——此时批次内已入队的写尚未提交，abort 才能保证
 * 它们不落库（异常若仅被 catch 而事务继续，已入队的写会照常提交）。
 */
async function runWriteTransaction(run: (tx: WriteTransaction) => void): Promise<WriteResult> {
    try {
        const db = await connect()
        const tx = db.transaction(OBJECT_STORE_NAME, 'readwrite')
        try {
            run(tx)
        } catch (error) {
            tx.abort()
            await tx.done.catch(() => {}) // 消费 abort 的拒绝，避免 unhandled rejection
            return { ok: false, reason: classifyWriteError(error) }
        }

        await tx.done
        return { ok: true }
    } catch (error) {
        return { ok: false, reason: classifyWriteError(error) }
    }
}

/**
 * 入队一条写请求并吞掉其 Promise。
 *
 * @remarks
 * 成败统一由事务 done 裁决，此处不单独处理；但请求 Promise 必须被消费——run 中途同步抛出并 abort 时，
 * 已入队请求的 Promise 会 reject，无人接住即 unhandled rejection。
 */
function enqueueWrite(pending: Promise<unknown>): void {
    void pending.catch(() => {})
}

/**
 * 把介质写入异常归类为 reason。
 *
 * @remarks
 * 连接不可用（InvalidStateError / VersionError / SecurityError）与配额溢出（QuotaExceededError）分开，
 * 其余归 unknown；不静默吞错。
 */
function classifyWriteError(error: unknown): WriteFailureReason {
    if (error instanceof DOMException) {
        // 配额溢出：以 name 判定
        if (error.name === 'QuotaExceededError') return 'quota-exceeded'
        if (error.name === 'SecurityError' || error.name === 'InvalidStateError' || error.name === 'VersionError') {
            return 'unavailable'
        }
    }

    return 'unknown'
}
