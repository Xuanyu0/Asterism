/**
 * 输入类型的唯一形状来源：分声明侧与运行期侧两块。
 *
 * @remarks
 * 声明侧描述“什么样的输入”才触发一条绑定；运行期侧描述一次分派随事件交给 run 的数据。
 * 两侧互不派生——声明是条件，运行期是观测。
 *
 * 本目录零运行时依赖，仅类型导入引擎的元素 id；只认识 DOM 事件与自己定义的词汇。
 * “作用域”不在本层：工具与子工具决定取哪一组绑定，归工具层。
 * 真实事件永远取具体值，模式可以取通配；通配只出现在模式一侧。
 */

import type { EdgeId, NodeId } from '@my-project/graph-engine'

// ═══════════ 共享基础 ═══════════

/** 二维点；渲染坐标与模型坐标共用此形状。 */
export interface Point {
    x: number
    y: number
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

/** 一次命中查询的结果：种类与元素 id 成对出现。 */
export type Hit = { kind: 'node'; id: NodeId } | { kind: 'edge'; id: EdgeId } | { kind: 'unknown' }

/** 命中的元素种类；`'unknown'` 表示底层没有识别到元素。声明与运行期共用。 */
export type HitKind = Hit['kind']

// ═══════════ 声明侧 ═══════════

/** 声明侧的命中条件：种类或任意。 */
export type HitKindPattern = HitKind | '*'

/** 声明侧的修饰键条件：某一组或任意。 */
export type ModifierPattern = Modifiers | '*'

/** 键盘声明：按下或松开某个键。 */
export interface KeyEventPattern {
    device: 'key'
    key: string
    form: 'press' | 'release'
    /** 只在指针此刻命中该种类时生效。 */
    hitKind: HitKindPattern
    /** 只在按着这一组修饰键时生效；键盘缺省精确匹配。 */
    modifiers: ModifierPattern
}

/** 指针按键声明：某个按键的一个形态。 */
export interface PointerKeyEventPattern {
    device: 'pointer'
    key: PointerKey
    form: PointerKeyForm
    /** 只在指针此刻命中该种类时生效。 */
    hitKind: HitKindPattern
    /** 只在按着这一组修饰键时生效；指针按键缺省精确匹配。 */
    modifiers: ModifierPattern
}

/** 指针悬停声明：命中变化时投递，一次变化一条。 */
export interface PointerHoverEventPattern {
    device: 'pointer'
    form: 'hover'
    /** 只在指针此刻命中该种类时生效。 */
    hitKind: HitKindPattern
    /** 只在按着这一组修饰键时生效；悬停缺省任意。 */
    modifiers: ModifierPattern
}

/** 指针滚轮声明：没有按键，只关心滚了没有。 */
export interface PointerWheelEventPattern {
    device: 'pointer'
    form: 'wheel'
    /** 只在指针此刻命中该种类时生效。 */
    hitKind: HitKindPattern
    /** 只在按着这一组修饰键时生效；滚轮缺省任意。 */
    modifiers: ModifierPattern
}

/** 指针移动声明：连续位移，没有命中维度。 */
export interface PointerMoveEventPattern {
    device: 'pointer'
    form: 'move'
    /** 只在按着这一组修饰键时生效；移动缺省任意。 */
    modifiers: ModifierPattern
}

/** 任意一种指针输入声明。 */
export type PointerEventPattern =
    | PointerKeyEventPattern
    | PointerHoverEventPattern
    | PointerWheelEventPattern
    | PointerMoveEventPattern

/**
 * 绑定声明：一条绑定要求“什么样的输入”才触发。
 *
 * @remarks
 * 只含可比较的维度，不含位置、元素 id 与滚动量——那些是运行时才发生的观测。
 * 命中与修饰键可取 `'*'`；设备、形态与按键永远精确。
 * 按设备分两支，指针一支再按形态分成四个变体，与运行期的事件层次对应。
 */
export type EventPattern = KeyEventPattern | PointerEventPattern

/**
 * 事件骨架：捕获者已确定、尚待输入状态补全的维度。
 *
 * @remarks
 * 只含设备、形态与按键；命中种类与修饰键由输入状态在补全时填入。
 * 滚动量不在骨架里：它属于运行期观测，由捕获者直接交给分派载体。
 */
export type EventSkeleton =
    | { device: 'key'; key: string; form: 'press' | 'release' }
    | { device: 'pointer'; key: PointerKey; form: PointerKeyForm }
    | { device: 'pointer'; form: 'hover' }
    | { device: 'pointer'; form: 'wheel' }
    | { device: 'pointer'; form: 'move' }

// ═══════════ 运行期侧 ═══════════

/**
 * 指针设备在运行时提供的观测。
 *
 * @remarks
 * 全部字段必填，无可选——当前形态没有的观测取该字段的单位元：
 *
 * - 非滚轮形态不滚动 → `delta` 为 `0`（缩放的空操作）
 *
 * `hit` 例外，它永远是采样当刻的真实结果：每次采样都会查询命中，
 * 最差是 `unknown`（空白 / 画布外 / 渲染器未就绪），而不是被人工抹零的值。
 * 因此移动事件同样携带真实命中；但按命中变化触发的逻辑必须绑悬停绑定，
 * 不得在移动绑定里轮询 `hit` 模拟悬停。
 */
export interface PointerRuntimeData {
    /** 采样当刻的指针位置（渲染坐标）。 */
    renderedPosition: Point
    /** 同一位置的模型坐标，按采样当刻的相机换算。 */
    modelPosition: Point
    /** 当前命中的元素；`unknown` 表示没有可识别的元素。 */
    hit: Hit
    /** 归一后的滚动量，正数向下 / 向后；非滚轮形态恒为 0。 */
    delta: number
}

/**
 * 键盘设备在运行时提供的观测。
 *
 * @remarks
 * 两支在任何事件上都可取，取值规则：
 *
 * - `key` 是本次事件对应的键，非键盘事件为空串
 * - `modifiers` 是此刻的修饰键组合，键盘事件排除正在按下的那个键自身
 *
 * 当前两者都还没有消费者。`key` 留给将来“由哪个键触发”的取用；
 * `modifiers` 留给框选收尾——按下与松开之间用户可能改变修饰键，
 * 而声明侧的通配匹配不会告诉回调当时按着什么。
 */
export interface KeyRuntimeData {
    /** 本次事件对应的键；非键盘事件为空串。当前无消费者。 */
    key: string
    /** 此刻的修饰键组合；键盘事件排除正在按下的键自身。当前无消费者。 */
    modifiers: Modifiers
}

/**
 * 一次分派随事件交给 run 的全部运行时数据。
 *
 * @remarks
 * 按设备链式组织：指针分支携带位置、命中与滚动量，键盘分支携带按键与修饰键。
 * 两个分支在任何事件上都可取——键盘事件携带真实的指针状态，指针事件携带真实的修饰键。
 * 未来新增设备（如触摸）是加字段，访问形式不变。
 *
 * 交给 run 的是快照：被调用之后新到的输入不会改写它，run 只能通过参数描述调用当刻的事实。
 */
export interface EventRuntimeData {
    pointer: PointerRuntimeData
    key: KeyRuntimeData
}

/**
 * 分派载体：一次分派同时携带条件与观测。
 *
 * @remarks
 * 只在内部分派链上流动——`matches` 只取 `pattern`，`run` 只取 `data`，
 * 任何一方都看不到另一方的字段。
 *
 * `pattern` 与 `EventPattern` 同类型，但真值侧永不出现 `'*'`：
 * 该值由输入状态补全，补全源（命中的种类、修饰键集合）本身不含通配。
 */
export interface DispatchedInput {
    pattern: EventPattern
    data: EventRuntimeData
}

// ═══════════ 绑定 ═══════════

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
    /** 事件模式；真实事件的条件须落在其中。 */
    when: EventPattern
    /**
     * 命中时执行；参数是本次分派的运行期观测。
     *
     * @returns 无返回值，或一个 Promise；拒绝由分派器交给注入的上报函数。
     */
    run(data: EventRuntimeData): void | Promise<void>
    /** UI 反馈；不给就既不画徽标也不弹瞬时反馈。 */
    ui?: BindingUi
}
