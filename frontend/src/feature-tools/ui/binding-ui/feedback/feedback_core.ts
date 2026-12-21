/**
 * 反馈 UI 的共享底层：元素结构、公共选项解析、呈现生命周期与清理。
 *
 * @remarks
 * 只供“锚定指针反馈”与“锚定画布反馈”复用，不直接产出反馈，不订阅输入或视口，也不持有全局单例。
 */

import type { Point } from '@/input/types'

/** 反馈的公共呈现选项。 */
export interface FeedbackBaseOptions {
    /** 不透明保持时长（毫秒）；`0` 即立刻淡出；缺省 800。 */
    holdMs?: number
    /** 淡出段时长（毫秒），同时驱动淡出过渡的 CSS 时长；缺省 200。 */
    fadeMs?: number
    /** 相对渲染锚点的右下方偏移（像素）；缺省 12。 */
    offsetPx?: number
    /** 文本字号（像素）；缺省 12。 */
    fontSizePx?: number
}

/** 共享底层接受的本次呈现选项；上浮能力仅由锚定画布反馈开放。 */
export interface FeedbackMotionOptions extends FeedbackBaseOptions {
    /** 向上浮动的距离（像素）；与 `floatUpMs` 同时大于 0 才启用，缺省不浮动。 */
    floatUpPx?: number
    /** 向上浮动所需时间（毫秒）；与 `floatUpPx` 同时大于 0 才启用，缺省不浮动。 */
    floatUpMs?: number
}

/** 共享底层在文本清空后的回调；供多实例场景自动销毁。 */
export interface FeedbackSessionOptions {
    /** 淡出完成并清空文本后调用。 */
    onCleared?(): void
}

/** 一条反馈的呈现会话。 */
export interface FeedbackSession {
    /**
     * 写入文本、选项与起始样式并安排淡出。
     *
     * @remarks
     * 首次调用时惰性创建元素并挂到 `document.body`；单槽覆盖旧内容并重置计时。
     * 每次调用都按缺省值合并本次选项，上一次的选项不会带入下一次。
     *
     * @param text - 要显示的文本
     * @param textColor - 文本颜色（行内样式值）；缺省清除行内颜色，沿用默认 class 文本色
     * @param options - 本次呈现选项
     * @param base - 本次呈现的渲染锚点（不叠加偏移前）
     */
    present(text: string, textColor: string | undefined, options: FeedbackMotionOptions | undefined, base: Point): void
    /** 按渲染锚点叠加本次偏移定位；文本为空时不写。 */
    placeAt(base: Point): void
    /** 立即淡出并在淡出段时长结束后清空；已在淡出或文本为空时无操作。 */
    endEarly(): void
    /** 清计时器并移除元素；重复调用安全。 */
    destroy(): void
}

/**
 * 创建一条反馈的呈现会话。
 *
 * @param callbacks - 文本清空后的回调
 * @returns 呈现、定位、提前结束与清理出口
 */
export function createFeedbackSession(callbacks: FeedbackSessionOptions = {}): FeedbackSession {
    let element: HTMLDivElement | null = null
    let textElement: HTMLSpanElement | null = null
    let fadeTimer: ReturnType<typeof setTimeout> | null = null
    let clearTimer: ReturnType<typeof setTimeout> | null = null
    let fadeDurationMs = DEFAULT_FADE_MS
    let offsetPx = DEFAULT_OFFSET_PX
    /** 已写入的 transform，用于跳过无变化的写入。 */
    let placedTransform: string | null = null

    function present(
        text: string,
        textColor: string | undefined,
        options: FeedbackMotionOptions | undefined,
        base: Point,
    ): void {
        const resolved = resolveBaseOptions(options)
        fadeDurationMs = resolved.fadeMs
        offsetPx = resolved.offsetPx
        const floatUpPx = options?.floatUpPx ?? 0
        const floatUpMs = options?.floatUpMs ?? 0
        const hasFloatUp = floatUpPx > 0 && floatUpMs > 0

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
        root.style.fontSize = `${resolved.fontSizePx}px`

        // 先关过渡写入起始态并提交布局，再启用过渡，避免起始态与目标态同帧被合并
        root.style.transition = 'none'
        root.style.opacity = '1'
        textSlot.style.transition = 'none'
        textSlot.style.transform = 'translateY(0px)'
        placeAt(base)
        // 只有上浮需要同帧重置并重播 transform 过渡时才强制提交布局；透明度淡出在后续计时器触发，无需每次同步布局
        if (hasFloatUp) void root.offsetWidth

        root.style.transitionProperty = 'opacity'
        root.style.transitionDuration = `${resolved.fadeMs}ms`
        root.style.transitionTimingFunction = 'ease-out'
        if (hasFloatUp) {
            textSlot.style.transitionProperty = 'transform'
            textSlot.style.transitionDuration = `${floatUpMs}ms`
            textSlot.style.transitionTimingFunction = FLOAT_UP_EASING
            textSlot.style.transform = `translateY(-${floatUpPx}px)`
        }

        fadeTimer = setTimeout(() => {
            if (element === null) return
            element.style.opacity = '0'
        }, resolved.holdMs)
        clearTimer = setTimeout(() => {
            if (textElement === null) return
            textElement.textContent = ''
            callbacks.onCleared?.()
        }, resolved.holdMs + resolved.fadeMs)
    }

    function placeAt(base: Point): void {
        if (element === null || textElement === null || textElement.textContent === '') return

        const x = base.x + offsetPx
        const y = base.y + offsetPx
        const transform = `translate3d(${x}px, ${y}px, 0)`
        if (transform === placedTransform) return

        placedTransform = transform
        element.style.transform = transform
    }

    function endEarly(): void {
        if (element === null || textElement === null || textElement.textContent === '') return
        // 已经在淡出或已结束就不再处理，避免反复延长文本的存活
        if (element.style.opacity !== '1') return

        clearTimers()
        element.style.opacity = '0'
        clearTimer = setTimeout(() => {
            if (textElement === null) return
            textElement.textContent = ''
            callbacks.onCleared?.()
        }, fadeDurationMs)
    }

    function destroy(): void {
        clearTimers()
        element?.remove()
        element = null
        textElement = null
        placedTransform = null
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

    return { present, placeAt, endEarly, destroy }
}

/** 缺省保持不透明时长（毫秒）。 */
const DEFAULT_HOLD_MS = 800
/** 缺省淡出段时长（毫秒），同时驱动淡出过渡的 CSS 时长。 */
const DEFAULT_FADE_MS = 200
/** 缺省相对渲染锚点的右下偏移（像素）。 */
const DEFAULT_OFFSET_PX = 12
/** 缺省文本字号（像素）。 */
const DEFAULT_FONT_SIZE_PX = 12
/** 默认文本色（Tailwind 类名）。 */
const DEFAULT_TEXT_COLOR = 'text-slate-500'
/** 向上浮动的缓动曲线（启动更快、收尾更缓）；手调点。 */
const FLOAT_UP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

function resolveBaseOptions(options?: FeedbackBaseOptions): Required<FeedbackBaseOptions> {
    return {
        holdMs: options?.holdMs ?? DEFAULT_HOLD_MS,
        fadeMs: options?.fadeMs ?? DEFAULT_FADE_MS,
        offsetPx: options?.offsetPx ?? DEFAULT_OFFSET_PX,
        fontSizePx: options?.fontSizePx ?? DEFAULT_FONT_SIZE_PX,
    }
}

function createElement(): { root: HTMLDivElement; text: HTMLSpanElement } {
    const root = document.createElement('div')
    root.className = `pointer-events-none fixed z-[60] leading-none ${DEFAULT_TEXT_COLOR} select-none`
    root.style.left = '0'
    root.style.top = '0'
    root.style.opacity = '0'
    root.style.fontSize = `${DEFAULT_FONT_SIZE_PX}px`
    root.style.willChange = 'transform'

    const text = document.createElement('span')
    text.style.display = 'inline-block'
    text.style.willChange = 'transform'
    root.appendChild(text)

    document.body.appendChild(root)
    return { root, text }
}
