/**
 * “反馈”UI：共享入口与呈现器工厂。
 *
 * @remarks
 * 共享入口懒创建单个呈现器实例，供工具、全局绑定与界面动作直接调用；重复发送复用同一实例以保持单槽覆盖，释放后再次发送会创建新实例。
 * 呈现器实例自持元素、指针订阅与两个计时器，互不干扰；调用方持有句柄，卸载时调 `dispose`。
 * 元素挂在 `document.body`，不进画布容器；每次 `show` 按选项决定跟随与浮动。
 * 跟随指针时指针移出画布即提前结束；不跟随时按触发当刻位置锚定并按时长走完。
 * 指针渲染坐标取自通知观测载荷。
 */

import { useInputStateNotifier } from '@/input/input_state_notifier'

import type { InputObservation, Point } from '@/input/types'

/** “反馈”呈现器的本次呈现选项。 */
export interface FeedbackOptions {
    /** 是否跟随指针；缺省 `true`。 */
    followPointer?: boolean
    /** 是否向上浮动；缺省 `false`。 */
    floatUp?: boolean
    /** 文本颜色（行内样式值）；缺省清除行内颜色，沿用默认 class 文本色。 */
    textColor?: string
    /** 是否立刻淡出；缺省 `false`。 */
    fadeOutImmediately?: boolean
}

/** “反馈”呈现器的两个出口。 */
export interface FlashFeedback {
    /**
     * 在指针旁呈现一条文本并安排淡出。
     *
     * @remarks
     * 元素首次调用时惰性创建并挂到 `document.body`；单槽覆盖旧文本并重置计时。
     * 每次调用都按缺省值合并本次选项，上一次的选项不会带入下一次。
     *
     * @param text - 要显示的文本
     * @param options - 本次呈现选项
     */
    show(text: string, options?: FeedbackOptions): void
    /** 退订、清两个计时器、移除元素；重复调用安全。 */
    dispose(): void
}

/** 共享反馈实例；首次发送时懒创建。 */
let sharedFeedback: FlashFeedback | null = null

/** 缺省保持不透明时长（毫秒）。 */
const FLASH_HOLD_MS = 800
/** 淡出段时长（毫秒），同时驱动淡出过渡的 CSS 时长。 */
const FLASH_FADE_MS = 200
/** 相对指针的右下偏移（像素）。 */
const FLASH_OFFSET_PX = 12
/** 向上浮动时元素下缘距指针的向上间距（像素）。 */
const FLASH_FLOAT_UP_PX = 12
/** 默认文本色（Tailwind 类名）。 */
const FLASH_DEFAULT_TEXT_COLOR = 'text-slate-500'

/**
 * 在指针旁呈现一条反馈。
 *
 * @param text - 要显示的文本
 * @param options - 本次呈现选项
 */
export function presentFeedback(text: string, options?: FeedbackOptions): void {
    sharedFeedback ??= createFlashFeedback()
    sharedFeedback.show(text, options)
}

/** 释放共享反馈实例；无实例或重复调用安全。 */
export function disposeFeedback(): void {
    sharedFeedback?.dispose()
    sharedFeedback = null
}

/**
 * 造一份独立的 “反馈”呈现器。
 *
 * @remarks
 * 订阅在构造时建立：记录最近一次指针位置与是否在画布内，跟随时据此定位并提前结束。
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
    /** 最近一次观测里指针是否在画布内；跟随时据此提前结束。 */
    let insideCanvas = false
    /** 本次呈现是否跟随指针；每次 `show` 重置。 */
    let followPointer = true
    /** 本次呈现是否向上浮动；每次 `show` 重置。 */
    let floatUp = false
    /** 已写入的 transform，用于跳过无变化的写入。 */
    let placedTransform: string | null = null

    const unsubscribe = useInputStateNotifier().subscribe((observation: InputObservation) => {
        lastPosition = observation.position
        insideCanvas = observation.insideCanvas

        if (!followPointer) return

        if (!insideCanvas) {
            endByLeavingCanvas()
            return
        }
        // 移回画布内不复现：文本可能还在（淡出未结束），等清空计时收掉
        placeAtPointer()
    })

    function show(text: string, options?: FeedbackOptions): void {
        if (disposed || !insideCanvas) return

        followPointer = options?.followPointer ?? true
        floatUp = options?.floatUp ?? false
        const fadeOutImmediately = options?.fadeOutImmediately ?? false

        element ??= createElement()

        clearTimers()
        element.textContent = text
        element.style.opacity = '1'
        element.style.color = options?.textColor ?? ''
        placeAtPointer()

        fadeTimer = setTimeout(
            () => {
                if (element === null) return
                // 立刻淡出时先提交不透明样式，避免同帧写入被合并而跳过过渡
                if (fadeOutImmediately) void element.offsetWidth
                element.style.opacity = '0'
            },
            fadeOutImmediately ? 0 : FLASH_HOLD_MS,
        )
        clearTimer = setTimeout(
            () => {
                if (element === null) return
                element.textContent = ''
            },
            (fadeOutImmediately ? 0 : FLASH_HOLD_MS) + FLASH_FADE_MS,
        )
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

        const x = lastPosition.x + FLASH_OFFSET_PX
        const y = floatUp ? lastPosition.y - FLASH_FLOAT_UP_PX : lastPosition.y + FLASH_OFFSET_PX
        const transform = floatUp
            ? `translate3d(${x}px, ${y}px, 0) translateY(-100%)`
            : `translate3d(${x}px, ${y}px, 0)`
        if (transform === placedTransform) return

        placedTransform = transform
        element.style.transform = transform
    }

    /** 离开画布即提前结束：立即淡出，淡出结束清空文本；移回不复现。 */
    function endByLeavingCanvas(): void {
        if (element === null || element.textContent === '') return
        // 已经在淡出或已结束就不再处理，避免反复延长文本的存活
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
    created.className = `pointer-events-none fixed z-[60] text-xs leading-none ${FLASH_DEFAULT_TEXT_COLOR} opacity-0 transition-opacity select-none`
    created.style.left = '0'
    created.style.top = '0'
    created.style.willChange = 'transform'
    created.style.transitionDuration = `${FLASH_FADE_MS}ms`
    document.body.appendChild(created)
    return created
}
