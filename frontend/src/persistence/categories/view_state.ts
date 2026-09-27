/**
 * 视图状态类别：把 `lastActiveRootId` 与 `navCardPosition` 合并存于单键 `view-state`，按字段读写。
 *
 * @remarks
 * 单键单记录：按字段的读改写都作用于整条记录，避免同域状态散落多键。
 * 本层不知道介质是谁（不引用 storage API），只把 key + 字符串交给 medium/。
 *
 * 错误策略（有意从宽，与 graph_data 的「失败必须可见」不同级）：
 * 视图状态属于「丢了只是不方便」，故整条记录 JSON 解析失败或形状不符时，
 * 读返回缺省（null）、写按新记录重建，一律不抛出。
 */

import type { GraphId } from '@my-project/graph-engine'

import { readString, writeString, type WriteResult } from '../medium/local_storage'

const VIEW_STATE_KEY = 'view-state'

/** 单键内承载的视图状态字段；两字段均可缺失。 */
interface ViewState {
    lastActiveRootId?: GraphId
    navCardPosition?: { x: number; y: number }
}

/**
 * 持久化用户最近一次使用的根图 ID。
 *
 * @remarks
 * 由 loadGraphToView 在加载成功后调用，启动时 restoreLastActiveRootId 据此恢复上次视图。
 * 只存储根图 ID，不校验对应图是否存在；写回整条记录，导航位置字段原样保留。
 *
 * @param rootId - 根图 ID
 * @returns 写入结果；失败时 reason 可判别。
 */
export function saveLastActiveRootId(rootId: GraphId): WriteResult {
    return writeViewState({ ...readViewState(), lastActiveRootId: rootId })
}

/**
 * 读取用户最近一次使用的根图 ID。
 *
 * @returns 从未保存过、记录损坏或字段形状不符时为 null；不校验对应 GraphData 是否存在或合法。
 */
export function loadLastActiveRootId(): GraphId | null {
    const state = readViewState()
    return typeof state.lastActiveRootId === 'string' ? state.lastActiveRootId : null
}

/**
 * 清除记录的最后活跃根图 ID。
 *
 * @remarks
 * 由 deleteGraphTree 在删除根图后调用，防止启动时尝试恢复已不存在的根图。
 * 只清该字段，不删除任何 GraphData，也不影响同记录内的导航位置。
 *
 * @returns 写入结果；失败时 reason 可判别。
 */
export function clearLastActiveRootId(): WriteResult {
    const state = readViewState()
    delete state.lastActiveRootId
    return writeViewState(state)
}

/**
 * 持久化导航卡片的最后位置。
 *
 * @param position - 卡片左上角在视口中的坐标（px）
 * @returns 写入结果；失败时 reason 可判别。
 */
export function saveNavCardPosition(position: { x: number; y: number }): WriteResult {
    return writeViewState({ ...readViewState(), navCardPosition: position })
}

/**
 * 读取导航卡片的最后位置。
 *
 * @remarks
 * 位置形状校验归本层：仅当 x / y 均为有限数时返回，否则视为无有效位置。
 * 「损坏 → 回退默认位置」的唯一判定源即此处，调用方拿到 null 后自行回退。
 *
 * @returns 无有效位置（缺失 / 损坏 / 形状不符）时为 null。
 */
export function loadNavCardPosition(): { x: number; y: number } | null {
    const raw = readViewState().navCardPosition
    if (raw && Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
        return { x: raw.x, y: raw.y }
    }
    return null
}

function readViewState(): ViewState {
    const stored = readString(VIEW_STATE_KEY)
    if (!stored.ok) return {}

    try {
        const parsed: unknown = JSON.parse(stored.value)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            return parsed as ViewState
        }
    } catch {
        // 损坏数据静默回退缺省：见文件头错误策略
    }

    return {}
}

function writeViewState(state: ViewState): WriteResult {
    return writeString(VIEW_STATE_KEY, JSON.stringify(state))
}
