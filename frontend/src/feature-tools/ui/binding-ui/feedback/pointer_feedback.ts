/**
 * 锚定指针反馈：跟随指针的全局单例。
 *
 * @remarks
 * 只订阅输入状态通知，不依赖渲染层，也不订阅视口变化；没有上浮能力。
 * 指针移出画布时提前淡出、移回不复现；无画布内观测时不显示。单槽覆盖并重置计时与本次选项。
 * 实例不自动销毁，由输入接线在挂载 / 释放时重置或释放。
 */

import { useInputStateNotifier } from '@/input/input_state_notifier'
import { createFeedbackSession } from './feedback_core'

import type { InputObservation, Point } from '@/input/types'
import type { FeedbackBaseOptions } from './feedback_core'

/** “锚定指针反馈”的本次呈现选项。 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 预留扩展的语义别名
export interface PointerFeedbackOptions extends FeedbackBaseOptions {}

/**
 * 在指针旁呈现一条反馈。
 *
 * @param text - 要显示的文本
 * @param textColor - 文本颜色（行内样式值）；缺省沿用默认文本色
 * @param options - 本次呈现选项
 */
export function presentPointerFeedback(text: string, textColor?: string, options?: PointerFeedbackOptions): void {
    sharedPointerFeedback ??= createPointerFeedback()
    sharedPointerFeedback.show(text, textColor, options)
}

/** 释放共享的锚定指针反馈实例；无实例或重复调用安全。 */
export function disposePointerFeedback(): void {
    sharedPointerFeedback?.dispose()
    sharedPointerFeedback = null
}

/** 锚定指针反馈呈现器的两个出口。 */
interface PointerFeedbackPresenter {
    show(text: string, textColor?: string, options?: PointerFeedbackOptions): void
    dispose(): void
}

/** 共享的锚定指针反馈呈现器；首次发送时懒创建。 */
let sharedPointerFeedback: PointerFeedbackPresenter | null = null

function createPointerFeedback(): PointerFeedbackPresenter {
    let lastPosition: Point = { x: 0, y: 0 }
    let insideCanvas = false
    let disposed = false

    const notifier = useInputStateNotifier()
    const initial = notifier.current()
    if (initial !== null) {
        lastPosition = initial.position
        insideCanvas = initial.insideCanvas
    }

    const session = createFeedbackSession()
    const unsubscribe = notifier.subscribe((observation: InputObservation) => {
        lastPosition = observation.position
        insideCanvas = observation.insideCanvas

        if (!insideCanvas) {
            session.endEarly()
            return
        }
        // 移回画布内不复现：文本可能还在（淡出未结束），等清空计时收掉
        session.placeAt(lastPosition)
    })

    function show(text: string, textColor?: string, options?: PointerFeedbackOptions): void {
        if (disposed || !insideCanvas) return
        session.present(text, textColor, options, lastPosition)
    }

    function dispose(): void {
        if (disposed) return
        disposed = true
        unsubscribe()
        session.destroy()
    }

    return { show, dispose }
}
