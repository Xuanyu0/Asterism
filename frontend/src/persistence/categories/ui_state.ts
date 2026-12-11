/**
 * UI 状态类别：与图数据、视图状态无关的界面偏好，单键 `ui-state`。
 *
 * @remarks
 * 与 `view-state` 分开：视图状态描述「上次看图看到哪」，UI 状态描述「界面偏好」。
 * 错误策略同视图状态：整条记录解析失败或形状不符时，读返回缺省、写按新记录重建，一律不抛出。
 */

import { readString, writeString, type WriteResult } from '../medium/local_storage'

const UI_STATE_KEY = 'ui-state'

/** 单键内承载的界面偏好字段；均可缺失。 */
interface UiState {
    renderHintDismissed?: boolean
}

/**
 * 持久化「不再显示渲染硬件提示」的选择。
 *
 * @param dismissed - true 表示用户选择不再看到该提示
 * @returns 写入结果；失败时 reason 可判别。
 */
export function saveRenderHintDismissed(dismissed: boolean): WriteResult {
    return writeUiState({ ...readUiState(), renderHintDismissed: dismissed })
}

/**
 * 读取「不再显示渲染硬件提示」的选择。
 *
 * @returns 用户选择过不再显示时为 true；从未保存或记录损坏时为 false。
 */
export function loadRenderHintDismissed(): boolean {
    return readUiState().renderHintDismissed === true
}

function readUiState(): UiState {
    const stored = readString(UI_STATE_KEY)
    if (!stored.ok) return {}

    try {
        const parsed: unknown = JSON.parse(stored.value)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            return parsed as UiState
        }
    } catch {
        // 损坏数据静默回退缺省：见文件头错误策略
    }

    return {}
}

function writeUiState(state: UiState): WriteResult {
    return writeString(UI_STATE_KEY, JSON.stringify(state))
}
