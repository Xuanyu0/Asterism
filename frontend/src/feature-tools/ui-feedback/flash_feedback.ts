/**
 * 画布绑定反馈：在指针旁短暂显示一条文本并淡出。
 *
 * @remarks
 * 元素挂在 `document.body` 上，不进入画布容器；画布因此不持有任何 UI 节点。
 * 单槽呈现：新的反馈覆盖旧的并重置计时；显示期间跟随指针。
 *
 * 指针坐标取自输入状态，是画布容器的局部坐标。当前容器铺满视口、无偏移，
 * 故可直接作为 `fixed` 定位的视口坐标；容器若将来出现偏移，需要恢复换算。
 */

import { useInputState } from '@/input/input_state'

/** 反馈总时长缺省值（含淡出）。 */
const FLASH_DEFAULT_DURATION_MS = 1000
/** 淡出段时长：保持段 = 总时长 − 本值。 */
const FLASH_FADE_MS = 200
/** 相对指针的固定偏移。 */
const FLASH_OFFSET_PX = 12

/** 是否已注册；未注册时 `showFlash` 安全跳过。 */
let active = false
/** 反馈元素；首次呈现时创建，卸载时移除。 */
let element: HTMLDivElement | null = null
/** 取消输入状态订阅的函数；未注册时为 null。 */
let unsubscribe: (() => void) | null = null
/** 保持段结束的计时器。 */
let fadeTimer: ReturnType<typeof setTimeout> | null = null
/** 清空文本的计时器。 */
let clearTimer: ReturnType<typeof setTimeout> | null = null

/** 注册反馈：开始跟随指针。 */
export function attachFlashFeedback(): void {
    detachFlashFeedback()
    active = true
    unsubscribe = useInputState().subscribe(placeAtPointer)
}

/** 卸载反馈：停止跟随、移除元素并清掉未完成的计时。 */
export function detachFlashFeedback(): void {
    clearTimers()
    element?.remove()
    element = null
    unsubscribe?.()
    unsubscribe = null
    active = false
}

/**
 * 在指针旁呈现一条反馈。
 *
 * @param text - 要显示的文本
 * @param durationMs - 总时长（含淡出）；缺省 1 秒
 */
export function showFlash(text: string, durationMs = FLASH_DEFAULT_DURATION_MS): void {
    if (!active) return

    element ??= createElement()

    clearTimers()
    element.textContent = text
    element.style.opacity = '1'
    placeAtPointer()

    fadeTimer = setTimeout(
        () => {
            if (element !== null) element.style.opacity = '0'
        },
        Math.max(durationMs - FLASH_FADE_MS, 0),
    )
    clearTimer = setTimeout(() => {
        if (element !== null) element.textContent = ''
    }, durationMs)
}

function createElement(): HTMLDivElement {
    const created = document.createElement('div')
    created.className =
        'pointer-events-none fixed z-[60] text-xs leading-none text-slate-500 opacity-0 transition-opacity duration-200 select-none'
    document.body.appendChild(created)
    return created
}

function placeAtPointer(): void {
    if (element === null || element.textContent === '') return

    const position = useInputState().pointerState().position
    element.style.left = `${position.x + FLASH_OFFSET_PX}px`
    element.style.top = `${position.y + FLASH_OFFSET_PX}px`
}

function clearTimers(): void {
    if (fadeTimer !== null) {
        clearTimeout(fadeTimer)
        fadeTimer = null
    }
    if (clearTimer !== null) {
        clearTimeout(clearTimer)
        clearTimer = null
    }
}
