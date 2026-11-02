/**
 * 绑定声明糖：四种事件变体各一个构造函数。
 *
 * @remarks
 * 只拼装、不判断。缺省值就是最常见的写法：命中缺省「任意」，修饰键按事件种类缺省——
 * 按键类缺省「不按」（精确），移动与滚轮缺省「任意」。
 * 糖覆盖不到的形态直接给 {@link Binding} 字面量，糖不是唯一入口；中止不单独造糖，用 `onPointer`。
 */

import type { Binding, BindingHint, Hit, InputEvent, Modifiers, PointerKey, PointerKeyForm } from './types'

/** 四种声明糖共享的选项。 */
export interface BindingOptions {
    /**
     * 只在这一组修饰键按下时生效；缺省看事件种类。
     *
     * @remarks
     * 按键类缺省 `''`（精确）；移动与滚轮缺省 `'*'`（不关心）。
     * 显式写 `'*'` 表示「与修饰键无关」，例如放置、平移。
     */
    modifiers?: Modifiers | '*'
    /** 只在指针命中该种类时生效；缺省 `'*'`（任意）。 */
    hit?: Hit | '*'
    /** 徽标提示；缺省不画。 */
    hint?: BindingHint
    /** 命中时执行；允许返回 Promise。 */
    run(event: InputEvent): void | Promise<void>
}

/**
 * 声明一条键盘绑定。
 *
 * @param key - 归一后的键名，如 `space` / `escape` / `ctrl`
 * @param form - 键盘只有按下与松开
 * @param options - 修饰键、命中、提示与回调
 * @returns 绑定：命中缺省「任意」，修饰键缺省「不按」
 */
export function onKey(key: string, form: 'press' | 'release', options: BindingOptions): Binding {
    return build({ device: 'key', key, form, hit: options.hit ?? '*', modifiers: options.modifiers ?? '' }, options)
}

/**
 * 声明一条指针按键绑定。
 *
 * @param key - 指针按键
 * @param form - 按下 / 松开 / 单击 / 双击 / 中止
 * @param options - 修饰键、命中、提示与回调
 * @returns 绑定：命中缺省「任意」，修饰键缺省「不按」
 */
export function onPointer(key: PointerKey, form: PointerKeyForm, options: BindingOptions): Binding {
    return build({ device: 'pointer', key, form, hit: options.hit ?? '*', modifiers: options.modifiers ?? '' }, options)
}

/**
 * 声明一条指针移动绑定。
 *
 * @remarks
 * 移动没有按键参与，所以没有 `key` 参数；修饰键缺省「任意」。
 *
 * @param options - 修饰键、命中、提示与回调
 * @returns 绑定：命中缺省「任意」
 */
export function onMove(options: BindingOptions): Binding {
    return build(
        { device: 'pointer', form: 'move', hit: options.hit ?? '*', modifiers: options.modifiers ?? '*' },
        options,
    )
}

/**
 * 声明一条滚轮绑定。
 *
 * @remarks
 * 模式不写 `delta`——绑定只关心「滚了」，不关心滚多少。
 *
 * @param options - 修饰键、命中、提示与回调
 * @returns 绑定：命中缺省「任意」，修饰键缺省「任意」
 */
export function onWheel(options: BindingOptions): Binding {
    return build(
        { device: 'pointer', form: 'wheel', hit: options.hit ?? '*', modifiers: options.modifiers ?? '*' },
        options,
    )
}

function build(when: InputEvent, options: BindingOptions): Binding {
    return { when, hint: options.hint, run: options.run }
}
