/**
 * 绑定声明糖：五种事件变体各一个构造函数。
 *
 * @remarks
 * 只拼装、不判断，缺省值取最常见的写法：命中种类缺省“任意”；修饰键按事件种类取缺省，
 * 按键类缺省“不按”（精确），移动、悬停与滚轮缺省“任意”。
 *
 * 糖不是唯一入口：覆盖不到的形态直接写 {@link Binding} 字面量；
 * 中止不单独造糖，用 `onPointer` 传 'abort'。
 *
 * 回调只接收运行期观测，不按形态分派，也不为收窄变体包一层运行期闭包。
 */

import type {
    Binding,
    BindingUi,
    EventPattern,
    HitKindPattern,
    ModifierPattern,
    PointerKey,
    PointerKeyForm,
    EventRuntimeData,
} from './types'

/** 命令回调：接收本次分派的运行期观测。 */
type RunCallback = (data: EventRuntimeData) => void | Promise<void>

/**
 * 声明一条键盘绑定。
 *
 * @param key - 归一后的键名，如 `space` / `escape` / `ctrl`
 * @param form - 键盘只有按下与松开
 * @param options - 修饰键、命中种类、反馈与回调
 * @returns 绑定：命中种类缺省“任意”，修饰键缺省“不按”
 */
export function onKey(
    key: string,
    form: 'press' | 'release',
    options: {
        /** 命中时执行；参数是运行期观测。 */
        run: RunCallback
        /** UI 反馈；缺省不产出提示与反馈。 */
        ui?: BindingUi
        /** 只在这一组修饰键按下时生效；键盘缺省 `''`（精确）。 */
        modifiers?: ModifierPattern
        /** 只在指针命中该种类时生效；缺省 `'*'`（任意）。 */
        hitKind?: HitKindPattern
    },
): Binding {
    return build(
        { device: 'key', key, form, hitKind: options.hitKind ?? '*', modifiers: options.modifiers ?? '' },
        options.run,
        options.ui,
    )
}

/**
 * 声明一条指针按键绑定。
 *
 * @param key - 指针按键
 * @param form - 按下 / 松开 / 单击 / 双击 / 中止
 * @param options - 修饰键、命中种类、反馈与回调
 * @returns 绑定：命中种类缺省“任意”，修饰键缺省“不按”
 */
export function onPointer(
    key: PointerKey,
    form: PointerKeyForm,
    options: {
        /** 命中时执行；参数是运行期观测。 */
        run: RunCallback
        /** UI 反馈；缺省不产出提示与反馈。 */
        ui?: BindingUi
        /** 只在这一组修饰键按下时生效；按键类缺省 `''`（精确）。 */
        modifiers?: ModifierPattern
        /** 只在指针命中该种类时生效；缺省 `'*'`（任意）。 */
        hitKind?: HitKindPattern
    },
): Binding {
    return build(
        { device: 'pointer', key, form, hitKind: options.hitKind ?? '*', modifiers: options.modifiers ?? '' },
        options.run,
        options.ui,
    )
}

/**
 * 声明一条指针移动绑定。
 *
 * @remarks
 * 移动没有按键参与，也没有命中维度（命中变化另有悬停事件），所以只剩修饰键可匹配。
 *
 * @param options - 修饰键、反馈与回调
 * @returns 绑定：修饰键缺省“任意”
 */
export function onMove(options: {
    /** 命中时执行；参数是运行期观测。 */
    run: RunCallback
    /** UI 反馈；缺省不产出提示与反馈。 */
    ui?: BindingUi
    /** 只在这一组修饰键按下时生效；移动缺省 `'*'`（不关心）。 */
    modifiers?: ModifierPattern
}): Binding {
    return build({ device: 'pointer', form: 'move', modifiers: options.modifiers ?? '*' }, options.run, options.ui)
}

/**
 * 声明一条指针悬停绑定。
 *
 * @remarks
 * 捕获者只在命中变化时投递悬停，因此 `run` 的次数等于命中切换次数，不是移动帧数。
 *
 * @param options - 命中种类、修饰键、反馈与回调
 * @returns 绑定：命中种类缺省“任意”，修饰键缺省“任意”
 */
export function onHover(options: {
    /** 命中时执行；参数是运行期观测。 */
    run: RunCallback
    /** UI 反馈；缺省不产出提示与反馈。 */
    ui?: BindingUi
    /** 只在这一组修饰键按下时生效；悬停缺省 `'*'`（不关心）。 */
    modifiers?: ModifierPattern
    /** 只在指针命中该种类时生效；缺省 `'*'`（任意）。 */
    hitKind?: HitKindPattern
}): Binding {
    return build(
        { device: 'pointer', form: 'hover', hitKind: options.hitKind ?? '*', modifiers: options.modifiers ?? '*' },
        options.run,
        options.ui,
    )
}

/**
 * 声明一条滚轮绑定。
 *
 * @remarks
 * 声明不写 `delta`：绑定只关心“滚了”，不关心滚多少；滚动量在运行期观测里。
 *
 * @param options - 命中种类、修饰键、反馈与回调
 * @returns 绑定：命中种类缺省“任意”，修饰键缺省“任意”
 */
export function onWheel(options: {
    /** 命中时执行；参数是运行期观测。 */
    run: RunCallback
    /** UI 反馈；缺省不产出提示与反馈。 */
    ui?: BindingUi
    /** 只在这一组修饰键按下时生效；滚轮缺省 `'*'`（不关心）。 */
    modifiers?: ModifierPattern
    /** 只在指针命中该种类时生效；缺省 `'*'`（任意）。 */
    hitKind?: HitKindPattern
}): Binding {
    return build(
        { device: 'pointer', form: 'wheel', hitKind: options.hitKind ?? '*', modifiers: options.modifiers ?? '*' },
        options.run,
        options.ui,
    )
}

function build(when: EventPattern, run: RunCallback, ui: BindingUi | undefined): Binding {
    return { when, run, ui }
}
