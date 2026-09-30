/**
 * localStorage 介质：按 key 存取字符串，服务视图状态。
 *
 * @remarks
 * 本层不解析数据（不认识 GraphData / JSON 结构），只搬运字符串。
 * 介质异常在这里翻译成结果 reason，上层只见到判别联合，不感知 DOMException。
 * 图数据的介质是同目录的 indexed_db.ts（IndexedDB）；
 * 本模块是 `localStorage` 字面量的唯一宿主（见 persistence/storage_boundary.test.ts 的介质边界断言）。
 */

/** 写失败的成因。 */
export type WriteFailureReason = 'quota-exceeded' | 'unavailable' | 'unknown'

/**
 * 写入结果。
 *
 * @remarks
 * reason 的成因（本类型由两个介质共用，成因按介质各表）：
 * - quota-exceeded：配额溢出（QuotaExceededError）
 * - unavailable：存储介质不可用——localStorage：访问 storage 本身抛异常（如隐私模式禁用）；
 *   IndexedDB：打不开库、被阻塞或版本变更
 * - unknown：其余未归类的写入异常
 */
export type WriteResult = { ok: true } | { ok: false; reason: WriteFailureReason }

/**
 * 字符串读取结果。
 *
 * @remarks
 * 缺 `corrupted`——JSON 解析是数据类别层的职责，介质只负责取回原始字符串。
 */
export type MediumReadResult = { ok: true; value: string } | { ok: false; reason: 'missing' | 'unavailable' }

/** 读取 key 对应的字符串；key 不存在为 missing，介质访问失败为 unavailable。 */
export function readString(key: string): MediumReadResult {
    let value: string | null
    try {
        value = localStorage.getItem(key)
    } catch {
        return { ok: false, reason: 'unavailable' }
    }

    return value === null ? { ok: false, reason: 'missing' } : { ok: true, value }
}

/** 写入 key 对应的字符串，覆盖旧值。 */
export function writeString(key: string, value: string): WriteResult {
    try {
        localStorage.setItem(key, value)
        return { ok: true }
    } catch (error) {
        return { ok: false, reason: classifyWriteError(error) }
    }
}

/**
 * 清空本介质（localStorage）全部 key，仅供测试隔离使用（生产路径不调用）。
 *
 * @remarks
 * 图数据介质（IndexedDB）的同名函数在 indexed_db.ts，两者互不影响——测试须按用例所涉介质各自调用。
 */
export function resetMediumForTests(): void {
    localStorage.clear()
}

/**
 * 把介质写入异常归类为 reason。
 *
 * @remarks
 * 配额溢出兼容旧 code：标准为 name === 'QuotaExceededError'，
 * 部分浏览器用 22（QUOTA_EXCEEDED_ERR）/ 1014（Firefox NS_ERROR_DOM_QUOTA_REACHED）。
 */
function classifyWriteError(error: unknown): WriteFailureReason {
    if (error instanceof DOMException) {
        if (error.name === 'QuotaExceededError' || error.code === 22 || error.code === 1014) {
            return 'quota-exceeded'
        }
        if (error.name === 'SecurityError') return 'unavailable'
    }

    return 'unknown'
}
