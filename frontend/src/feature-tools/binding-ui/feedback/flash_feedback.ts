/**
 * “反馈” 呈现器工厂：造一份在指针旁短暂显示文本并淡出的独立实例。
 *
 * @remarks
 * 实例自持元素、指针订阅与两个计时器，互不干扰；调用方持有句柄，卸载时调 `dispose`。
 * 元素挂在 `document.body`，不进画布容器；单槽呈现，显示期间跟随指针。
 * 指针移出画布即提前结束：立即淡出、淡出结束清空文本，移回不复现。
 * 指针渲染坐标取自通知观测载荷，当前容器铺满视口、无偏移，可直接作 `fixed` 视口坐标；
 * 容器若出现偏移，需恢复换算。
 */

import { useInputStateNotifier } from '@/input/input_state_notifier'

import type { InputObservation, Point } from '@/input/types'

/** 反馈总时长缺省值（含淡出）。 */
const FLASH_DEFAULT_DURATION_MS = 1000
/** 淡出段时长：保持段 = 总时长 − 本值。 */
const FLASH_FADE_MS = 200
/** 相对指针的固定偏移。 */
const FLASH_OFFSET_PX = 12

/** “反馈” 呈现器的两个出口。 */
export interface FlashFeedback {
    /**
     * 在指针旁呈现一条文本并安排淡出。
     *
     * @remarks
     * 元素首次调用时惰性创建并挂到 `document.body`；单槽覆盖旧文本并重置计时。
     *
     * @param text - 要显示的文本
     * @param durationMs - 总时长（含淡出）；缺省 1 秒
     */
    show(text: string, durationMs?: number): void
    /** 退订、清两个计时器、移除元素；重复调用安全。 */
    dispose(): void
}

/**
 * 造一份独立的 “反馈” 呈现器。
 *
 * @remarks
 * 订阅在构造时建立，只用于跟随指针；订阅源是输入状态通知模块。
 *
 * @returns `show` 呈现、`dispose` 释放
 */
export function createFlashFeedback(): FlashFeedback {
    let element: HTMLDivElement | null = null
    let fadeTimer: ReturnType<typeof setTimeout> | null = null
    let clearTimer: ReturnType<typeof setTimeout> | null = null
    let disposed = false
    /** 最近一次观测里的渲染坐标；`show` 与订阅回调都据此定位。 */
    let lastPosition: Point = { x: 0, y: 0 }
    /** 最近一次观测里指针是否在画布内；移出时据此提前结束。 */
    let insideCanvas = false
    /** 已写入的位移，用于跳过无变化的写入。 */
    let placedX = Number.NaN
    let placedY = Number.NaN

    const unsubscribe = useInputStateNotifier().subscribe((observation: InputObservation) => {
        lastPosition = observation.position
        insideCanvas = observation.insideCanvas

        if (!insideCanvas) {
            endByLeavingCanvas()
            return
        }
        // 移回画布内不复现：文本可能还在（淡出未结束），等清空计时收掉
        placeAtPointer()
    })

    function show(text: string, durationMs = FLASH_DEFAULT_DURATION_MS): void {
        if (disposed || !insideCanvas) return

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
            if (element === null) return
            element.textContent = ''
        }, durationMs)
    }

    function dispose(): void {
        if (disposed) return
        disposed = true
        unsubscribe()
        clearTimers()
        element?.remove()
        element = null
    }

    function placeAtPointer(): void {
        if (element === null || element.textContent === '') return

        // transform 只走合成、不触发布局；同坐标跳过写入
        const x = lastPosition.x + FLASH_OFFSET_PX
        const y = lastPosition.y + FLASH_OFFSET_PX
        if (x === placedX && y === placedY) return

        placedX = x
        placedY = y
        element.style.transform = `translate3d(${x}px, ${y}px, 0)`
    }

    /** 离开画布即提前结束：立即淡出，淡出结束清空文本；移回不复现。 */
    function endByLeavingCanvas(): void {
        if (element === null || element.textContent === '') return
        // 已经在淡出或已结束：不再重排，避免反复延长文本的存活
        if (element.style.opacity !== '1') return

        clearTimers()
        element.style.opacity = '0'
        clearTimer = setTimeout(() => {
            if (element !== null) element.textContent = ''
        }, FLASH_FADE_MS)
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

    return { show, dispose }
}

function createElement(): HTMLDivElement {
    const created = document.createElement('div')
    created.className =
        'pointer-events-none fixed z-[60] text-xs leading-none text-slate-500 opacity-0 transition-opacity duration-200 select-none'
    // 定位一律走 transform：left/top 固定为零，避免每帧触发布局
    created.style.left = '0'
    created.style.top = '0'
    created.style.willChange = 'transform'
    document.body.appendChild(created)
    return created
}
