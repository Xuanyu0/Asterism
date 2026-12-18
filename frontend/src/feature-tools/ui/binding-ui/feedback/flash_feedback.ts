/**
 * “反馈”UI：共享入口与呈现器工厂。
 *
 * @remarks
 * 共享入口懒创建单个呈现器实例，供工具、全局绑定与界面动作直接调用；重复发送复用同一实例以保持单槽覆盖，释放后再次发送会创建新实例。
 * 呈现器实例自持元素、指针订阅与两个计时器，互不干扰；调用方持有句柄，卸载时调 `dispose`。
 * 元素挂在 `document.body`，不进画布容器；每次 `show` 按选项决定跟随、上浮、时长、颜色与偏移。
 * 跟随指针时指针移出画布即提前结束；不跟随时把触发当刻位置锚定为模型点并随视口重投影，移出画布不提前结束、按时长走完。
 * 指针渲染坐标取自通知观测载荷。
 */

import { useRenderer } from '@/cytoscape/useRenderer'
import { useInputStateNotifier } from '@/input/input_state_notifier'

import type { InputObservation, Point } from '@/input/types'

/** “反馈”呈现器的本次呈现选项。 */
export interface FeedbackOptions {
    /** 是否跟随指针；缺省 `true`。 */
    followPointer?: boolean
    /** 向上浮动的距离（像素）；与 `floatUpMs` 同时大于 0 才启用，缺省不浮动。 */
    floatUpPx?: number
    /** 向上浮动所需时间（毫秒）；与 `floatUpPx` 同时大于 0 才启用，缺省不浮动。 */
    floatUpMs?: number
    /** 不透明保持时长（毫秒）；`0` 即立刻淡出；缺省 800。 */
    holdMs?: number
    /** 淡出段时长（毫秒），同时驱动淡出过渡的 CSS 时长；缺省 200。 */
    fadeMs?: number
    /** 相对指针的右下方偏移（像素）；缺省 12。 */
    offsetPx?: number
    /** 文本字号（像素）；缺省 12。 */
    fontSizePx?: number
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
     * @param textColor - 文本颜色（行内样式值）；缺省清除行内颜色，沿用默认 class 文本色
     * @param options - 本次呈现选项
     */
    show(text: string, textColor?: string, options?: FeedbackOptions): void
    /** 退订、清两个计时器、移除元素；重复调用安全。 */
    dispose(): void
}

/**
 * 在指针旁呈现一条反馈。
 *
 * @param text - 要显示的文本
 * @param textColor - 文本颜色（行内样式值）；缺省沿用默认文本色
 * @param options - 本次呈现选项
 */
export function presentFeedback(text: string, textColor?: string, options?: FeedbackOptions): void {
    sharedFeedback ??= createFlashFeedback()
    sharedFeedback.show(text, textColor, options)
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
 * 构造时先读取通知模块缓存的最近观测，再建立订阅，避免首次 `show` 在尚无新观测时被误判为画布外。
 * 订阅持续记录最近一次指针位置与是否在画布内，跟随时据此定位并提前结束；同时订阅视口变化，为不跟随的模型锚点重投影。
 *
 * @returns `show` 呈现、`dispose` 释放
 */
export function createFlashFeedback(): FlashFeedback {
    let element: HTMLDivElement | null = null
    let textElement: HTMLSpanElement | null = null
    let fadeTimer: ReturnType<typeof setTimeout> | null = null
    let clearTimer: ReturnType<typeof setTimeout> | null = null
    let disposed = false
    /** 最近一次观测里的渲染坐标；`show` 与订阅回调都据此定位。 */
    let lastPosition: Point = { x: 0, y: 0 }
    /** 最近一次观测里指针是否在画布内；跟随时据此提前结束。 */
    let insideCanvas = false
    /** 本次呈现是否跟随指针；每次 `show` 重置。 */
    let followPointer = true
    /** 不跟随指针时的模型锚点；每次 `show` 重置。 */
    let modelAnchor: Point | null = null
    /** 本次呈现相对指针的偏移（像素）；每次 `show` 重置。 */
    let pointerOffsetPx = FLASH_OFFSET_PX
    /** 本次呈现的淡出段时长（毫秒）；每次 `show` 重置。 */
    let fadeDurationMs = FLASH_FADE_MS
    /** 已写入的 transform，用于跳过无变化的写入。 */
    let placedTransform: string | null = null

    const notifier = useInputStateNotifier()
    const initial = notifier.current()
    if (initial !== null) {
        lastPosition = initial.position
        insideCanvas = initial.insideCanvas
    }

    const unsubscribe = notifier.subscribe((observation: InputObservation) => {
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

    const renderer = useRenderer()
    const unsubscribeViewport = renderer.onViewportChange(() => {
        if (followPointer || modelAnchor === null) return
        placeAtPointer()
    })

    function show(text: string, textColor?: string, options?: FeedbackOptions): void {
        if (disposed || !insideCanvas) return

        followPointer = options?.followPointer ?? true
        modelAnchor = followPointer ? null : renderer.toModelPosition(lastPosition)
        const floatUpPx = options?.floatUpPx ?? 0
        const floatUpMs = options?.floatUpMs ?? 0
        const holdMs = options?.holdMs ?? FLASH_HOLD_MS
        fadeDurationMs = options?.fadeMs ?? FLASH_FADE_MS
        pointerOffsetPx = options?.offsetPx ?? FLASH_OFFSET_PX
        const visibleMs = holdMs + fadeDurationMs

        if (element === null || textElement === null) {
            const created = createElement()
            element = created.root
            textElement = created.text
        }
        const root = element
        const textSlot = textElement

        clearTimers()
        textSlot.textContent = text
        root.style.color = textColor ?? ''
        root.style.fontSize = `${options?.fontSizePx ?? FLASH_DEFAULT_FONT_SIZE_PX}px`

        // 先关过渡写入起始态并提交布局，再启用过渡，避免起始态与目标态同帧被合并
        root.style.transition = 'none'
        root.style.opacity = '1'
        textSlot.style.transition = 'none'
        textSlot.style.transform = 'translateY(0px)'
        placeAtPointer()
        void root.offsetWidth

        root.style.transitionProperty = 'opacity'
        root.style.transitionDuration = `${fadeDurationMs}ms`
        root.style.transitionTimingFunction = 'ease-out'
        if (floatUpPx > 0 && floatUpMs > 0) {
            textSlot.style.transitionProperty = 'transform'
            textSlot.style.transitionDuration = `${floatUpMs}ms`
            textSlot.style.transitionTimingFunction = FLASH_FLOAT_UP_EASING
            textSlot.style.transform = `translateY(-${floatUpPx}px)`
        }

        fadeTimer = setTimeout(() => {
            if (element === null) return
            element.style.opacity = '0'
        }, holdMs)
        clearTimer = setTimeout(() => {
            if (textElement === null) return
            textElement.textContent = ''
        }, visibleMs)
    }

    function dispose(): void {
        if (disposed) return
        disposed = true
        unsubscribe()
        unsubscribeViewport()
        clearTimers()
        element?.remove()
        element = null
        textElement = null
    }

    /** 跟随指针时按最近渲染坐标定位；不跟随时按模型锚点重投影。定位与文本槽位的上浮动效互不覆盖。 */
    function placeAtPointer(): void {
        if (element === null || textElement === null || textElement.textContent === '') return

        const base = !followPointer && modelAnchor !== null ? renderer.toRenderedPosition(modelAnchor) : lastPosition
        const x = base.x + pointerOffsetPx
        const y = base.y + pointerOffsetPx
        const transform = `translate3d(${x}px, ${y}px, 0)`
        if (transform === placedTransform) return

        placedTransform = transform
        element.style.transform = transform
    }

    /** 离开画布即提前结束：立即淡出，淡出结束清空文本；移回不复现。 */
    function endByLeavingCanvas(): void {
        if (element === null || textElement === null || textElement.textContent === '') return
        // 已经在淡出或已结束就不再处理，避免反复延长文本的存活
        if (element.style.opacity !== '1') return

        clearTimers()
        element.style.opacity = '0'
        clearTimer = setTimeout(() => {
            if (textElement !== null) textElement.textContent = ''
        }, fadeDurationMs)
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

/** 共享反馈实例；首次发送时懒创建。 */
let sharedFeedback: FlashFeedback | null = null

/** 缺省保持不透明时长（毫秒）。 */
const FLASH_HOLD_MS = 800
/** 缺省淡出段时长（毫秒），同时驱动淡出过渡的 CSS 时长。 */
const FLASH_FADE_MS = 200
/** 缺省相对指针的右下偏移（像素）。 */
const FLASH_OFFSET_PX = 12
/** 缺省文本字号（像素）。 */
const FLASH_DEFAULT_FONT_SIZE_PX = 12
/** 默认文本色（Tailwind 类名）。 */
const FLASH_DEFAULT_TEXT_COLOR = 'text-slate-500'
/** 向上浮动的缓动曲线（启动更快、收尾更缓）；手调点。 */
const FLASH_FLOAT_UP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

function createElement(): { root: HTMLDivElement; text: HTMLSpanElement } {
    const root = document.createElement('div')
    root.className = `pointer-events-none fixed z-[60] leading-none ${FLASH_DEFAULT_TEXT_COLOR} select-none`
    root.style.left = '0'
    root.style.top = '0'
    root.style.opacity = '0'
    root.style.fontSize = `${FLASH_DEFAULT_FONT_SIZE_PX}px`
    root.style.willChange = 'transform'

    const text = document.createElement('span')
    text.style.display = 'inline-block'
    text.style.willChange = 'transform'
    root.appendChild(text)

    document.body.appendChild(root)
    return { root, text }
}
