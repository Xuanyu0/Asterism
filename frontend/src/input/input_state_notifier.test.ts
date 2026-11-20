/**
 * input_state_notifier 的单元测试：单例、带载荷广播、遍历安全、退订幂等与实例隔离。
 */

import { createInputStateNotifier, useInputStateNotifier } from './input_state_notifier'

import type { InputObservation } from './types'

function observation(): InputObservation {
    return { position: { x: 1, y: 2 }, hit: { kind: 'unknown' }, insideCanvas: true, modifiers: '' }
}

describe('input_state_notifier', () => {
    test('单例：useInputStateNotifier 复用同一实例', () => {
        expect(useInputStateNotifier()).toBe(useInputStateNotifier())
    })

    test('广播把同一份载荷交给每个订阅者', () => {
        const notifier = createInputStateNotifier()
        const first: InputObservation[] = []
        const second: InputObservation[] = []
        notifier.subscribe((value) => first.push(value))
        notifier.subscribe((value) => second.push(value))

        const payload = observation()
        notifier.notify(payload)

        expect(first).toEqual([payload])
        expect(second).toEqual([payload])
        expect(first[0]).toBe(payload)
    })

    test('广播前复制集合：回调里增删订阅者不影响本次遍历', () => {
        const notifier = createInputStateNotifier()
        const calls: string[] = []
        let unsubscribeB: () => void = () => {}

        notifier.subscribe(() => {
            calls.push('a')
            // 回调里新加的订阅者：本次不应被调用
            notifier.subscribe(() => calls.push('late'))
            // 回调里退订的订阅者：已在复制的快照里，本次仍应被调用
            unsubscribeB()
        })
        unsubscribeB = notifier.subscribe(() => calls.push('b'))

        notifier.notify(observation())

        expect(calls).toEqual(['a', 'b'])
    })

    test('退订幂等：重复调用安全，退订后不再收到广播', () => {
        const notifier = createInputStateNotifier()
        const received: InputObservation[] = []
        const unsubscribe = notifier.subscribe((value) => received.push(value))

        notifier.notify(observation())
        unsubscribe()
        unsubscribe()
        notifier.notify(observation())

        expect(received).toHaveLength(1)
    })

    test('独立实例互不干扰', () => {
        const notifier = createInputStateNotifier()
        const other = createInputStateNotifier()
        const received: InputObservation[] = []
        notifier.subscribe((value) => received.push(value))

        other.notify(observation())

        expect(received).toHaveLength(0)
    })

    test('current：未广播前为 null，广播后返回最近一次载荷', () => {
        const notifier = createInputStateNotifier()
        expect(notifier.current()).toBeNull()

        const first = observation()
        notifier.notify(first)
        expect(notifier.current()).toBe(first)

        const second = { ...first, position: { x: 9, y: 9 } }
        notifier.notify(second)
        expect(notifier.current()).toBe(second)
    })
})
