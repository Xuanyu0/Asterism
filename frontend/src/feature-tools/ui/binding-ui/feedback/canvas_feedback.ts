/**
 * 锚定画布反馈：按模型坐标锚定的多实例反馈。
 *
 * @remarks
 * 每次 `show` 当刻读取最近输入观测，用渲染层把指针位置换算成模型锚点；视口变化时重投影为渲染坐标并叠加屏幕像素偏移。
 * 每条消息独立实例，可同时显示多条；淡出清空后自动销毁。不订阅输入通知，不支持跟随指针。
 */

import { useRenderer } from '@/cytoscape/useRenderer'
import { useInputStateNotifier } from '@/input/input_state_notifier'
import { createFeedbackSession } from './feedback_core'

import type { Point } from '@/input/types'
import type { FeedbackBaseOptions, FeedbackSession } from './feedback_core'

/** “锚定画布反馈”的本次呈现选项。 */
export interface CanvasFeedbackOptions extends FeedbackBaseOptions {
    /** 向上浮动的距离（像素）；与 `floatUpMs` 同时大于 0 才启用，缺省不浮动。 */
    floatUpPx?: number
    /** 向上浮动所需时间（毫秒）；与 `floatUpPx` 同时大于 0 才启用，缺省不浮动。 */
    floatUpMs?: number
}

/** “锚定画布反馈”实例的两个出口。 */
export interface CanvasFeedback {
    /**
     * 在触发当刻指针所处的画布位置呈现一条文本。
     *
     * @param text - 要显示的文本
     * @param textColor - 文本颜色（行内样式值）；缺省沿用默认文本色
     * @param options - 本次呈现选项
     */
    show(text: string, textColor?: string, options?: CanvasFeedbackOptions): void
    /** 提前结束并释放实例，之后 `show` 无操作；重复调用安全。 */
    dispose(): void
}

/**
 * 创建一份独立的锚定画布反馈实例。
 *
 * @remarks
 * 构造时不创建 DOM、不订阅输入或视口；首次有效 `show` 时才创建元素并订阅视口变化。
 * 淡出清空后实例自动销毁，之后 `show` 为无操作。
 * 无观测或指针在画布外时 `show` 不显示，也不创建 DOM、计时器或订阅。
 *
 * @returns `show` 呈现、`dispose` 提前释放
 */
export function createCanvasFeedback(): CanvasFeedback {
    let disposed = false
    let session: FeedbackSession | null = null
    let unsubscribeViewport: (() => void) | null = null
    let modelAnchor: Point | null = null

    function show(text: string, textColor?: string, options?: CanvasFeedbackOptions): void {
        if (disposed) return
        const observation = useInputStateNotifier().current()
        if (observation === null || !observation.insideCanvas) return

        const renderer = useRenderer()
        modelAnchor = renderer.toModelPosition(observation.position)
        session ??= createFeedbackSession({ onCleared: dispose })
        unsubscribeViewport ??= renderer.onViewportChange(() => {
            if (modelAnchor === null || session === null) return
            session.placeAt(renderer.toRenderedPosition(modelAnchor))
        })
        session.present(text, textColor, options, renderer.toRenderedPosition(modelAnchor))
    }

    function dispose(): void {
        if (disposed) return
        disposed = true
        unsubscribeViewport?.()
        unsubscribeViewport = null
        modelAnchor = null
        session?.destroy()
        session = null
    }

    return { show, dispose }
}

/**
 * 创建一条独立的锚定画布反馈并立即显示；无观测或指针在画布外时不显示。
 *
 * @param text - 要显示的文本
 * @param textColor - 文本颜色（行内样式值）；缺省沿用默认文本色
 * @param options - 本次呈现选项
 */
export function presentCanvasFeedback(text: string, textColor?: string, options?: CanvasFeedbackOptions): void {
    createCanvasFeedback().show(text, textColor, options)
}
