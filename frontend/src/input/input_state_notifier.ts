/**
 * 输入状态通知：持有订阅者与最近一次观测，广播带载荷的观测快照。
 *
 * @remarks
 * 形状与 `input_state.ts` 同族：`createInputStateNotifier()` 造实例，
 * `useInputStateNotifier()` 懒创建并复用。
 * 缓存最近一次观测，供“构造即绘制”的呈现器在订阅前取一次当前值。
 */

import type { InputObservation } from './types'

/** 输入状态通知器的三个出口。 */
export interface InputStateNotifier {
    /** 订阅观测广播；给提示和反馈 ui 使用；返回幂等的退订函数。 */
    subscribe(listener: (observation: InputObservation) => void): () => void
    /** 广播一份观测快照；由状态模块在每次写入后调用。 */
    notify(observation: InputObservation): void
    /** 最近一次广播的观测；尚未采样过时为 null。 */
    current(): InputObservation | null
}

let singleton: InputStateNotifier | null = null

/** 取全应用唯一的那份通知器（懒创建）。 */
export function useInputStateNotifier(): InputStateNotifier {
    if (singleton === null) singleton = createInputStateNotifier()
    return singleton
}

/** 造一份独立的通知器；不注册为单例。 */
export function createInputStateNotifier(): InputStateNotifier {
    const listeners = new Set<(observation: InputObservation) => void>()
    let lastObservation: InputObservation | null = null

    function subscribe(listener: (observation: InputObservation) => void): () => void {
        listeners.add(listener)
        // Set.delete 对同一元素天然幂等，重复退订是空操作
        return () => {
            listeners.delete(listener)
        }
    }

    function notify(observation: InputObservation): void {
        lastObservation = observation
        // 先复制集合：回调里增删订阅者不影响本次遍历
        // oxlint-disable-next-line unicorn/no-useless-spread -- 快照拷贝是有意的
        for (const listener of [...listeners]) listener(observation)
    }

    function current(): InputObservation | null {
        return lastObservation
    }

    return { subscribe, notify, current }
}
