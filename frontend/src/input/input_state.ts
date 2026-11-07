/**
 * 输入状态：按下的修饰键、指针位置与命中的唯一来源。
 *
 * @remarks
 * 形状是「工厂 + 懒单例」，与项目里其余共享状态同族：`createInputState()` 造实例，
 * `useInputState()` 懒创建并复用。
 *
 * 状态必须共享而不是注入：它被捕获者写、被徽标 / 悬停 / 装配层读。需要隔离实例时
 * （单测、多画布）用 `createInputState()` 自己造一份。
 *
 * 按钮的按下与松开**不在本模块**：位掩码由捕获者持有，避免两个写者。
 */

import type { EventSkeleton, Hit, HitProbe, InputEvent, Modifiers, PointerSnapshot, Point } from './types'

/** 命中变化的前后值；订阅方据此自行解释悬停方向。 */
export interface HitChange {
    previous: HitProbe
    current: HitProbe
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
    /** 当前指针状态快照；`position` 与内部共用同一个对象，调用方不得改写。 */
    pointerState(): PointerSnapshot
    /** 一次写全三个字段，避免读到「新位置 + 旧命中」的中间态；三个字段都同值时不通知。 */
    setPointerState(position: Point, probe: HitProbe): void
    /** 只重置命中、保留位置——位置是「最后一次已知位置」，仍然有效。 */
    resetHit(): void
    /**
     * 事件合成：按「骨架 + 按键」补全此刻的命中与修饰键，得到一条完整事件。
     *
     * @remarks
     * 骨架可能来自真实输入，也可能是调用方凭空构造的（提示预览）；本函数不区分两者。
     * 消费者（如徽标）不得自行拼事件——命中与修饰键的取值规则只有这一处。
     * 键盘形态若按键本身是修饰键，事件里会清掉它自己那一位。
     */
    completeEvent(skeleton: EventSkeleton): InputEvent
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

    /** 指针在容器内部的局部像素；移出画布时仍会更新，平移与拖动需要它继续跟手。 */
    let pointerPosition: Point = { x: 0, y: 0 }

    let hit: Hit = 'none'

    /** 命中元素 id，与 `hit` 配对；空白命中时为空。 */
    let targetId: string | undefined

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
        return { position: pointerPosition, hit, targetId }
    }

    function setPointerState(position: Point, probe: HitProbe): void {
        // 三个字段都同值就不广播：指针事件可能与上一帧完全一样
        const positionChanged = position.x !== pointerPosition.x || position.y !== pointerPosition.y
        const hitChanged = probe.hit !== hit || probe.targetId !== targetId
        if (!positionChanged && !hitChanged) return

        const previous = snapshot()
        pointerPosition = position
        hit = probe.hit
        targetId = probe.targetId
        notify()
        publishHitChange(previous)
    }

    function resetHit(): void {
        if (hit === 'none' && targetId === undefined) return

        const previous = snapshot()
        hit = 'none'
        targetId = undefined
        notify()
        publishHitChange(previous)
    }

    function completeEvent(skeleton: EventSkeleton): InputEvent {
        // 修饰键自身被按下时清掉自己那一位，否则 `{ key: 'alt', modifiers: '' }` 永远命中不了
        if (skeleton.device === 'key') return { ...skeleton, hit, modifiers: modifierState(skeleton.key) }
        if (skeleton.form === 'move') return { ...skeleton, modifiers: modifierState() }
        if (skeleton.form === 'hover') return { ...skeleton, hit, id: targetId, modifiers: modifierState() }
        return { ...skeleton, hit, modifiers: modifierState() }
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

    function snapshot(): HitProbe {
        return { hit, targetId }
    }

    function publishHitChange(previous: HitProbe): void {
        if (previous.hit === hit && previous.targetId === targetId) return
        for (const listener of hitListeners) listener({ previous, current: snapshot() })
    }

    return {
        modifierState,
        pressModifier,
        releaseModifier,
        clearModifiers,
        pointerState,
        setPointerState,
        resetHit,
        completeEvent,
        subscribe,
        subscribeHit,
        notify,
    }
}
