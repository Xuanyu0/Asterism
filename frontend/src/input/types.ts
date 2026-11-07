/**
 * 输入层的词汇表
 * 作用域 * 事件 = 一个绑定
 * 逻辑与设计上，一条绑定将 (架构，用户交互，逻辑事件，UI 反馈) 绑定在一起
 *
 * @remarks
 * 本目录是零外部依赖的叶子，只认识 DOM 事件与自己定义的词汇；术语含义见开发术语表。
 * 真实事件永远取具体值，模式可以取通配；通配只出现在模式一侧。
 */

/** 容器局部像素坐标。 */
export interface Point {
    x: number
    y: number
}

/** 指针下方的命中种类。 */
export type Hit = 'none' | 'node' | 'edge'

/**
 * 一次命中查询的结果。
 *
 * @remarks
 * `targetId` 只在命中节点或边时给出；空白命中没有 id。
 */
export interface HitProbe {
    hit: Hit
    targetId?: string
}

/** 指针状态快照：位置 + 命中。 */
export interface PointerSnapshot extends HitProbe {
    position: Point
}

/**
 * 修饰键的规范组合，顺序固定 `ctrl → alt → shift`，共八种取值（含空串）。
 *
 * @remarks
 * 顺序固定使同一组修饰键只有一个字符串表示，`ctrl+alt` 与 `alt+ctrl` 不会同时存在。
 */
export type Modifiers = '' | 'ctrl' | 'alt' | 'shift' | 'ctrl+alt' | 'ctrl+shift' | 'alt+shift' | 'ctrl+alt+shift'

/** 指针按键。 */
export type PointerKey = 'left' | 'middle' | 'right'

/**
 * 指针按键事件的形态：一次按键交互的完整生命周期。
 *
 * @remarks
 * 每次按下恰好有一个终结——松开或中止（指针被系统中止、捕获丢失、窗口失焦）。
 */
export type PointerKeyForm = 'press' | 'release' | 'click' | 'double-click' | 'abort'

/** 键盘的一次按下或松开：没有单击与双击，也没有「第几键」。 */
export interface KeyInputEvent {
    device: 'key'
    key: string
    form: 'press' | 'release'
    hit: Hit | '*'
    modifiers: Modifiers | '*'
}

/**
 * 指针按键的一次交互。
 *
 * @remarks
 * 形态覆盖整个生命周期：按下 / 松开 / 单击 / 双击 / 中止。
 * 每次按下恰好有一个终结——松开或中止（指针被系统中止、捕获丢失、窗口失焦）。
 */
export interface PointerButtonInputEvent {
    device: 'pointer'
    key: PointerKey
    form: PointerKeyForm
    hit: Hit | '*'
    modifiers: Modifiers | '*'
}

/**
 * 指针移动：只有位移，没有命中。
 *
 * @remarks
 * 移动是连续量，与「指针下方换成了什么」是两件事：后者另投一条悬停事件。
 * 拆开的收益是没有命中维度的绑定不会与「只对某类命中生效」的绑定抢同一条查表。
 */
export interface PointerMoveInputEvent {
    device: 'pointer'
    form: 'move'
    modifiers: Modifiers | '*'
}

/** 指针命中变化：进入、离开，或换到另一个元素。`id` 只在命中的是元素时给出。 */
export interface PointerHoverInputEvent {
    device: 'pointer'
    form: 'hover'
    hit: Hit | '*'
    id?: string
    modifiers: Modifiers | '*'
}

/** 指针滚轮：没有按键，`delta` 由捕获者归一后随真实事件携带。 */
export interface PointerWheelInputEvent {
    device: 'pointer'
    form: 'wheel'
    hit: Hit | '*'
    modifiers: Modifiers | '*'
    /**
     * 归一后的滚动量，正数向下 / 向后。
     *
     * @remarks
     * 可选是为了让模式能省略它——绑定只关心「滚了」，不关心滚多少；真实事件总是携带。
     */
    delta?: number
}

/**
 * 一次输入。
 *
 * @remarks
 * 五个变体按「有没有按键 / 有没有载荷」划分，非法组合写不出来。
 */
export type InputEvent =
    | KeyInputEvent
    | PointerButtonInputEvent
    | PointerMoveInputEvent
    | PointerHoverInputEvent
    | PointerWheelInputEvent

/**
 * 事件骨架：五个变体各自去掉 input_state.ts 进行补充后剩下的部分。
 *
 * @remarks
 * 捕获者只投递已确定的维度（设备 / 形态 / 按键 / 滚动量），命中与修饰键留空；
 * 声明糖构造 `when` 时复用同一形状，只补默认值，不读运行时状态。
 */
export type EventSkeleton =
    | Omit<KeyInputEvent, 'hit' | 'modifiers'>
    | Omit<PointerButtonInputEvent, 'hit' | 'modifiers'>
    | Omit<PointerMoveInputEvent, 'modifiers'>
    | Omit<PointerHoverInputEvent, 'hit' | 'id' | 'modifiers'>
    | Omit<PointerWheelInputEvent, 'hit' | 'modifiers'>

/**
 * 一条绑定的 UI 反馈。
 *
 * @remarks
 * 1. `badge`：查表即读，不执行也能画
 * 2. `flash`：执行成功后调用，内部直接呈现，不返回数据
 */
export interface BindingUi {
    badge?: { glyph: string; tone?: 'invalid' }
    flash?(): void
}

/** 一条绑定：事件模式 + 处理函数 + UI 反馈。 */
export interface Binding {
    /** 事件模式；真实事件须落在其中。 */
    when: InputEvent
    /**
     * 命中时执行。
     *
     * @returns 无返回值，或一个 Promise；拒绝由分派器交给注入的上报函数。
     */
    run(event: InputEvent): void | Promise<void>
    /** UI 反馈；不给就既不画徽标也不弹瞬时反馈。 */
    ui?: BindingUi
}

/**
 * 一个工具的绑定，按子工具分组。
 *
 * @remarks
 * 键就是子工具名，`null` 表示工具顶层。绑定上没有子工具字段——它是查表的键。
 */
export type SubToolBindings = ReadonlyMap<string | null, readonly Binding[]>

/** 一个工具：绑定表 + 子工具（派生值）+ 生命周期。 */
export interface Tool {
    bindings: SubToolBindings
    /** 当前子工具名；必须是派生值，不能是存储的副本。 */
    subTool(): string | null
    activate?(): void
    deactivate?(): void
}
