/**
 * 绑定声明糖：四种事件变体各一个构造函数。
 *
 * @remarks
 * 只拼装、不判断。缺省值就是最常见的写法：命中缺省「任意」，修饰键按事件种类缺省——
 * 按键类缺省「不按」（精确），移动与滚轮缺省「任意」。
 * 糖覆盖不到的形态直接给 {@link Binding} 字面量，糖不是唯一入口；中止不单独造糖，用 `onPointer`。
 *
 * 类型守卫收在糖内：调用方的 `run` 直接拿到对应变体，不必先判断 `form` / `device`。
 */

import type {
    Binding,
    BindingUi,
    Hit,
    InputEvent,
    KeyInputEvent,
    Modifiers,
    PointerButtonInputEvent,
    PointerKey,
    PointerKeyForm,
    PointerMoveInputEvent,
    PointerWheelInputEvent,
} from './types'

/** 每种糖共享的执行与反馈选项。 */
interface BindingRunOptions<T extends InputEvent> {
    /** UI 反馈；缺省不产出徽标与瞬时反馈。 */
    ui?: BindingUi
    /** 命中时执行；参数已是该变体的精确类型。 */
    run(event: T): void | Promise<void>
}

/** 按键类绑定共享的匹配选项。 */
interface KeyedMatchOptions {
    /**
     * 只在这一组修饰键按下时生效；缺省看事件种类。
     *
     * @remarks
     * 按键类缺省 `''`（精确）；滚轮缺省 `'*'`（不关心）。
     * 显式写 `'*'` 表示「与修饰键无关」。
     */
    modifiers?: Modifiers | '*'
    /** 只在指针命中该种类时生效；缺省 `'*'`（任意）。 */
    hit?: Hit | '*'
}

/** 键盘绑定的选项。 */
export interface KeyBindingOptions extends BindingRunOptions<KeyInputEvent>, KeyedMatchOptions {}

/** 指针按键绑定的选项。 */
export interface PointerBindingOptions extends BindingRunOptions<PointerButtonInputEvent>, KeyedMatchOptions {}

/** 滚轮绑定的选项。 */
export interface WheelBindingOptions extends BindingRunOptions<PointerWheelInputEvent>, KeyedMatchOptions {}

/** 移动绑定的选项：匹配字段叫 `hover`，与移动事件一致。 */
export interface MoveBindingOptions extends BindingRunOptions<PointerMoveInputEvent> {
    /** 只在这一组修饰键按下时生效；缺省 `'*'`（不关心）。 */
    modifiers?: Modifiers | '*'
    /** 只在移动后指针悬停在该种类时生效；缺省 `'*'`（任意）。 */
    hover?: Hit | '*'
}

/**
 * 声明一条键盘绑定。
 *
 * @param key - 归一后的键名，如 `space` / `escape` / `ctrl`
 * @param form - 键盘只有按下与松开
 * @param options - 修饰键、命中、反馈与回调
 * @returns 绑定：命中缺省「任意」，修饰键缺省「不按」
 */
export function onKey(key: string, form: 'press' | 'release', options: KeyBindingOptions): Binding {
    return build(
        { device: 'key', key, form, hit: options.hit ?? '*', modifiers: options.modifiers ?? '' },
        (event) => {
            if (event.device !== 'key') return
            return options.run(event)
        },
        options.ui,
    )
}

/**
 * 声明一条指针按键绑定。
 *
 * @param key - 指针按键
 * @param form - 按下 / 松开 / 单击 / 双击 / 中止
 * @param options - 修饰键、命中、反馈与回调
 * @returns 绑定：命中缺省「任意」，修饰键缺省「不按」
 */
export function onPointer(key: PointerKey, form: PointerKeyForm, options: PointerBindingOptions): Binding {
    return build(
        { device: 'pointer', key, form, hit: options.hit ?? '*', modifiers: options.modifiers ?? '' },
        (event) => {
            if (event.device !== 'pointer' || !('key' in event)) return
            return options.run(event)
        },
        options.ui,
    )
}

/**
 * 声明一条指针移动绑定。
 *
 * @remarks
 * 移动没有按键参与，所以没有 `key` 参数；匹配字段是 `hover`，修饰键缺省「任意」。
 *
 * @param options - 修饰键、悬停目标、反馈与回调
 * @returns 绑定：悬停缺省「任意」
 */
export function onMove(options: MoveBindingOptions): Binding {
    return build(
        { device: 'pointer', form: 'move', hover: options.hover ?? '*', modifiers: options.modifiers ?? '*' },
        (event) => {
            if (event.form !== 'move') return
            return options.run(event)
        },
        options.ui,
    )
}

/**
 * 声明一条滚轮绑定。
 *
 * @remarks
 * 模式不写 `delta`——绑定只关心「滚了」，不关心滚多少。
 *
 * @param options - 修饰键、命中、反馈与回调
 * @returns 绑定：命中缺省「任意」，修饰键缺省「任意」
 */
export function onWheel(options: WheelBindingOptions): Binding {
    return build(
        { device: 'pointer', form: 'wheel', hit: options.hit ?? '*', modifiers: options.modifiers ?? '*' },
        (event) => {
            if (event.form !== 'wheel') return
            return options.run(event)
        },
        options.ui,
    )
}

function build(when: InputEvent, run: (event: InputEvent) => void | Promise<void>, ui: BindingUi | undefined): Binding {
    return { when, run, ui }
}
