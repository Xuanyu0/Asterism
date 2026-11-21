/**
 * “提示” 呈现器工厂：按当前作用域的绑定表与观测画出提示符号。
 *
 * @remarks
 * 实例自持元素与通知订阅，互不干扰；调用方持有句柄，作用域退出时调 `dispose`。
 * 元素挂在 `document.body`，`pointer-events-none`、不遮挡画布；首次需要显示时惰性创建。
 * 只订阅通知模块，观测从载荷取，不回读输入状态；本作用域的表由提供函数每次读取。
 */

import { matches } from '@/input/binding_match'
import { useInputStateNotifier } from '@/input/input_state_notifier'

import type { Binding, BindingHint, EventPattern, InputObservation, Point } from '@/input/types'

/** 提示相对指针的固定偏移（右上）。 */
const HINT_OFFSET_X = 14
const HINT_OFFSET_Y = -14
/** 常规浅色与 `invalid` 醒目色。 */
const HINT_COLOR = '#e2e8f0'
const HINT_INVALID_COLOR = '#ef4444'

/** “提示” 呈现器的出口。 */
export interface HintBadge {
    /** 退订、移除元素；重复调用安全。 */
    dispose(): void
}

/**
 * 造一份独立的 “提示” 呈现器。
 *
 * @remarks
 * 构造时先用通知模块缓存的最近观测画一次，再开始订阅，避免出现“造好了却还没画”的中间态；
 * 尚未采样过时什么都不画。每次通知都做一次全量重算。绑定表由提供函数每次读取、不快照一次：
 * 子工具切换后表会变，提示必须跟着当前的表走。
 *
 * @param provideBindings - 读取本作用域当前绑定表的函数（每次重算各调一次）
 * @returns `dispose` 释放
 */
export function createHintBadge(provideBindings: () => readonly Binding[]): HintBadge {
    let element: HTMLDivElement | null = null
    let disposed = false
    /** 已写入的位移、字形、色调与可见性，用于跳过无变化的写入。 */
    let placedX = Number.NaN
    let placedY = Number.NaN
    let placedGlyph = ''
    let placedTone: 'default' | 'invalid' | null = null
    let visible = false

    const notifier = useInputStateNotifier()
    const initial = notifier.current()
    if (initial !== null) render(initial)

    const unsubscribe = notifier.subscribe(render)

    function dispose(): void {
        if (disposed) return
        disposed = true
        unsubscribe()
        element?.remove()
        element = null
    }

    function render(observation: InputObservation): void {
        if (disposed) return

        // 指针不在画布内就不提示：此时按下去不该出现画布的符号
        if (!observation.insideCanvas) {
            hide()
            return
        }

        const hint = findHint(observation)
        if (hint === undefined) {
            hide()
            return
        }

        show(hint, observation.position)
    }

    function findHint(observation: InputObservation): BindingHint | undefined {
        // 假设手势固定为左键按下，命中种类与修饰键取自观测；复用输入层匹配函数取首条命中
        const pattern: EventPattern = {
            device: 'pointer',
            key: 'left',
            form: 'press',
            hitKind: observation.hit.kind,
            modifiers: observation.modifiers,
        }
        for (const binding of provideBindings()) {
            if (matches(binding.when, pattern)) return binding.ui?.hint
        }
        return undefined
    }

    function show(hint: BindingHint, position: Point): void {
        element ??= createElement()

        if (placedGlyph !== hint.glyph) {
            placedGlyph = hint.glyph
            element.textContent = hint.glyph
        }

        const tone = hint.tone === 'invalid' ? 'invalid' : 'default'
        if (placedTone !== tone) {
            placedTone = tone
            element.style.color = tone === 'invalid' ? HINT_INVALID_COLOR : HINT_COLOR
        }

        // transform 只走合成、不触发布局；同坐标跳过写入
        const x = position.x + HINT_OFFSET_X
        const y = position.y + HINT_OFFSET_Y
        if (x !== placedX || y !== placedY) {
            placedX = x
            placedY = y
            element.style.transform = `translate3d(${x}px, ${y}px, 0)`
        }

        if (!visible) {
            visible = true
            element.style.display = 'block'
        }
    }

    function hide(): void {
        // 不显示时保留元素，只切可见性，不重复创建
        if (element === null || !visible) return

        visible = false
        element.style.display = 'none'
    }

    function createElement(): HTMLDivElement {
        const created = document.createElement('div')
        created.className = 'pointer-events-none fixed z-[60] select-none'
        // 定位一律走 transform：left/top 固定为零，避免每帧触发布局
        created.style.left = '0'
        created.style.top = '0'
        created.style.willChange = 'transform'
        created.style.display = 'none'
        created.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace'
        created.style.fontSize = '16px'
        created.style.lineHeight = '1'
        created.style.color = HINT_COLOR
        created.style.textShadow = '0 0 2px #0f172a, 0 1px 4px rgb(15 23 42 / 70%)'
        document.body.appendChild(created)
        return created
    }

    return { dispose }
}
