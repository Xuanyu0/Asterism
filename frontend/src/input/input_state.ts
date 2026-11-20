/**
 * 输入状态：修饰键、指针渲染坐标、命中与是否在画布内的唯一来源。
 *
 * @remarks
 * 形状是“工厂 + 懒单例”，与项目里其余共享状态同族：`createInputState()` 造实例，
 * `useInputState()` 懒创建并复用。
 *
 * 状态必须共享而不是注入：写入后经 `input_state_notifier` 把观测广播给呈现器。
 * 本模块只做状态的持有与读写（条件补全、修饰键真值），不持有订阅者，也不负责通知的生命周期。
 * 需要隔离状态时（单测）用 `createInputState()` 自己造一份；它只隔离状态，
 * 通知仍走 `input_state_notifier` 的单例，多画布需要另配通知实例。
 *
 * 按钮的按下与松开**不在本模块**：位掩码由捕获者持有，避免两个写者。
 * 模型坐标与滚动量也**不在本模块**：前者由捕获者在采样当刻按相机换算一次、随采样结果供分派复用，
 * 后者由捕获者归一；两者都只在采样结果与分派载体里出现。
 */

import { useInputStateNotifier } from './input_state_notifier'
import { hitsEqual } from './utils'

import type { EventPattern, EventSkeleton, Hit, Modifiers, PointerSnapshot, Point } from './types'

/** 输入状态的读写入口。 */
export interface InputState {
    /**
     * 当前修饰键组合的规范字符串（如 `'ctrl+alt'`）。
     *
     * @param skip - 要排除的键名（通常是正被按下的那个修饰键自身）；非修饰键传进来是空操作。
     * @returns 规范顺序的字符串；没有修饰键按下时为空串
     */
    modifierState(skip?: string): Modifiers
    /** 记下一个按下的修饰键；重复按下为空操作，调用方负责判定它确实是修饰键。 */
    pressModifier(name: string): void
    /** 摘掉一个修饰键；它本来没按下时为空操作。 */
    releaseModifier(name: string): void
    /** 清空修饰键；失焦与中止时用。集合本就为空时为空操作（不广播）。 */
    clearModifiers(): void
    /** 当前指针状态快照；`position` 与 `hit` 均与内部字段共享引用，调用方不得改写。 */
    pointerState(): PointerSnapshot
    /** 一次写全位置、命中与是否在画布内，避免读到“新位置 + 旧命中”的中间态；三项都同值时跳过写入与广播。 */
    setPointerState(position: Point, hit: Hit, insideCanvas: boolean): void
    /** 只重置命中为“未识别”、保留位置与画布内外；位置是“最后一次已知位置”，仍然有效。 */
    resetHit(): void
    /**
     * 标记指针已离开画布：命中归零、画布内外翻假并广播；位置保留。
     *
     * @remarks
     * 指针移出窗口后不再有移动事件，靠采样无法把“在外”写进状态——离开事件必须自己写一次。
     */
    markPointerOutside(): void
    /** 按骨架补出修饰键真值：键盘事件排除正被按下的那个修饰键自身。 */
    modifiersOf(skeleton: EventSkeleton): Modifiers
    /**
     * 把事件骨架补全成条件侧的声明。
     *
     * @remarks
     * 命中种类取自已持有的命中，修饰键（键盘还需排除自身那位）取自集合。
     * 骨架可能来自真实输入，也可能是调用方凭空构造的；本函数不区分两者。
     * 只产出条件：位置、元素 id 与滚动量不在此处，它们属于分派载体的观测侧。
     * 返回类型沿用 `EventPattern`，但补出的命中种类与修饰键恒为具体值，不含通配。
     */
    completePattern(skeleton: EventSkeleton): EventPattern
}

let singleton: InputState | null = null

/** 修饰键的规范顺序：决定 `modifierState()` 拼出的字符串（`ctrl+alt`，不是 `alt+ctrl`）。 */
const MODIFIER_ORDER = ['ctrl', 'alt', 'shift'] as const

/** 取全应用唯一的那份输入状态（懒创建）。 */
export function useInputState(): InputState {
    if (singleton === null) singleton = createInputState()
    return singleton
}

/** 造一份独立的输入状态；不注册为单例。 */
export function createInputState(): InputState {
    /** 当前按下的修饰键名；按下与松开是独立操作，所以用集合而不是三个布尔。 */
    const pressed = new Set<string>()

    /** 指针的渲染坐标；移出画布时仍会更新，平移与拖动需要它继续跟手。 */
    let pointerPosition: Point = { x: 0, y: 0 }

    let hit: Hit = { kind: 'unknown' }

    /** 指针是否落在画布内；与命中是两个维度，画布空白时命中不可识别但它仍为真。 */
    let pointerInsideCanvas = false

    function pressModifier(name: string): void {
        if (pressed.has(name)) return
        pressed.add(name)
        broadcast()
    }

    function releaseModifier(name: string): void {
        if (!pressed.delete(name)) return
        broadcast()
    }

    function clearModifiers(): void {
        if (pressed.size === 0) return
        pressed.clear()
        broadcast()
    }

    function setPointerState(position: Point, nextHit: Hit, insideCanvas: boolean): void {
        // 三项都同值就不广播：指针事件可能与上一帧完全一样
        const positionChanged = position.x !== pointerPosition.x || position.y !== pointerPosition.y
        if (!positionChanged && insideCanvas === pointerInsideCanvas && hitsEqual(hit, nextHit)) return

        pointerPosition = position
        hit = nextHit
        pointerInsideCanvas = insideCanvas
        broadcast()
    }

    function resetHit(): void {
        if (hit.kind === 'unknown') return

        hit = { kind: 'unknown' }
        broadcast()
    }

    function markPointerOutside(): void {
        if (hit.kind === 'unknown' && !pointerInsideCanvas) return

        hit = { kind: 'unknown' }
        pointerInsideCanvas = false
        broadcast()
    }

    function broadcast(): void {
        useInputStateNotifier().notify({
            position: pointerPosition,
            hit,
            insideCanvas: pointerInsideCanvas,
            modifiers: modifierState(),
        })
    }

    function modifierState(skip?: string): Modifiers {
        return MODIFIER_ORDER.filter((name) => pressed.has(name) && name !== skip).join('+') as Modifiers
    }

    function completePattern(skeleton: EventSkeleton): EventPattern {
        if (skeleton.device === 'key') {
            return { ...skeleton, hitKind: hit.kind, modifiers: modifiersOf(skeleton) }
        }
        if (skeleton.form === 'move') {
            return { ...skeleton, modifiers: modifiersOf(skeleton) }
        }
        return { ...skeleton, hitKind: hit.kind, modifiers: modifiersOf(skeleton) }
    }

    function pointerState(): PointerSnapshot {
        return { position: pointerPosition, hit, insideCanvas: pointerInsideCanvas }
    }

    function modifiersOf(skeleton: EventSkeleton): Modifiers {
        // 修饰键自身被按下时清掉自己那一位，否则 `{ key: 'alt', modifiers: '' }` 永远命中不了
        return skeleton.device === 'key' ? modifierState(skeleton.key) : modifierState()
    }

    return {
        modifierState,
        pressModifier,
        releaseModifier,
        clearModifiers,
        pointerState,
        setPointerState,
        resetHit,
        markPointerOutside,
        completePattern,
        modifiersOf,
    }
}
