/**
 * 输入状态：按下的修饰键、指针位置与命中的唯一来源。
 *
 * @remarks
 * 形状是“工厂 + 懒单例”，与项目里其余共享状态同族：`createInputState()` 造实例，
 * `useInputState()` 懒创建并复用。
 *
 * 状态必须共享而不是注入：它被捕获者写、被徽标 / 悬停 / 装配层读。需要隔离实例时
 * （单测、多画布）用 `createInputState()` 自己造一份。
 *
 * 按钮的按下与松开**不在本模块**：位掩码由捕获者持有，避免两个写者。
 * 模型坐标与滚动量也**不在本模块**：前者由捕获者在采样当刻按相机换算一次、随采样结果供分派复用，
 * 后者由捕获者归一；两者都只在采样结果与分派载体里出现。
 */

import { hitsEqual } from './utils'

import type { EventPattern, EventSkeleton, Hit, Modifiers, Point } from './types'

/** 命中变化的前后值；订阅方据此自行解释悬停方向。 */
export interface HitChange {
    previous: Hit
    current: Hit
}

/** 指针状态快照：渲染坐标 + 命中；不含模型坐标，模型坐标由捕获者采样时换算。 */
export interface PointerSnapshot {
    position: Point
    hit: Hit
}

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
    /** 清空修饰键；失焦与中止时用。集合本就为空时不通知。 */
    clearModifiers(): void
    /** 当前指针状态快照；`position` 与 `hit` 均与内部字段共享引用，调用方不得改写。 */
    pointerState(): PointerSnapshot
    /** 一次写全位置与命中，避免读到“新位置 + 旧命中”的中间态；两者都同值时不通知。 */
    setPointerState(position: Point, hit: Hit): void
    /** 只重置命中为“未识别”、保留位置——位置是“最后一次已知位置”，仍然有效。 */
    resetHit(): void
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
    /** 订阅通用失效通知（修饰键、位置、命中任一变化，或工具切换了子工具）；返回退订函数。 */
    subscribe(listener: () => void): () => void
    /** 订阅命中变化；同值不通知。返回退订函数。 */
    subscribeHit(listener: (change: HitChange) => void): () => void
    /** 广播一次通用失效通知；分派器在执行完处理函数后调用（处理函数可能切换了子工具）。 */
    notify(): void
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

    /** 通用失效的订阅者。 */
    const listeners = new Set<() => void>()

    /** 命中变化的订阅者。 */
    const hitListeners = new Set<(change: HitChange) => void>()

    /** 指针的渲染坐标；移出画布时仍会更新，平移与拖动需要它继续跟手。 */
    let pointerPosition: Point = { x: 0, y: 0 }

    let hit: Hit = { kind: 'unknown' }

    function notify(): void {
        for (const listener of listeners) listener()
    }

    function modifierState(skip?: string): Modifiers {
        return MODIFIER_ORDER.filter((name) => pressed.has(name) && name !== skip).join('+') as Modifiers
    }

    function pressModifier(name: string): void {
        if (pressed.has(name)) return
        pressed.add(name)
        notify()
    }

    function releaseModifier(name: string): void {
        if (!pressed.delete(name)) return
        notify()
    }

    function clearModifiers(): void {
        if (pressed.size === 0) return
        pressed.clear()
        notify()
    }

    function pointerState(): PointerSnapshot {
        return { position: pointerPosition, hit }
    }

    function setPointerState(position: Point, nextHit: Hit): void {
        // 位置与命中都同值就不广播：指针事件可能与上一帧完全一样
        const positionChanged = position.x !== pointerPosition.x || position.y !== pointerPosition.y
        if (!positionChanged && hitsEqual(hit, nextHit)) return

        const previous = hit
        pointerPosition = position
        hit = nextHit
        notify()
        publishHitChange(previous)
    }

    function resetHit(): void {
        if (hit.kind === 'unknown') return

        const previous = hit
        hit = { kind: 'unknown' }
        notify()
        publishHitChange(previous)
    }

    function modifiersOf(skeleton: EventSkeleton): Modifiers {
        // 修饰键自身被按下时清掉自己那一位，否则 `{ key: 'alt', modifiers: '' }` 永远命中不了
        return skeleton.device === 'key' ? modifierState(skeleton.key) : modifierState()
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

    function subscribe(listener: () => void): () => void {
        listeners.add(listener)
        return () => {
            listeners.delete(listener)
        }
    }

    function subscribeHit(listener: (change: HitChange) => void): () => void {
        hitListeners.add(listener)
        return () => {
            hitListeners.delete(listener)
        }
    }

    function publishHitChange(previous: Hit): void {
        if (hitsEqual(previous, hit)) return
        for (const listener of hitListeners) listener({ previous, current: hit })
    }

    return {
        modifierState,
        pressModifier,
        releaseModifier,
        clearModifiers,
        pointerState,
        setPointerState,
        resetHit,
        completePattern,
        modifiersOf,
        subscribe,
        subscribeHit,
        notify,
    }
}
