/**
 * input_state 的单元测试：修饰键规范顺序、命中变化通道、假设帧与重置命中。
 */

import { createInputState, useInputState } from './input_state'
import type { HitChange } from './input_state'

describe('input_state', () => {
    test('修饰键：规范顺序，读取时可排除自身', () => {
        const state = createInputState()

        state.pressModifier('shift')
        state.pressModifier('ctrl')
        state.pressModifier('alt')

        expect(state.modifierState()).toBe('ctrl+alt+shift')
        expect(state.modifierState('alt')).toBe('ctrl+shift')
        // 非修饰键传入是空操作
        expect(state.modifierState('a')).toBe('ctrl+alt+shift')
    })

    test('修饰键：重复按下 / 松开是空操作，清空后为空串', () => {
        const state = createInputState()

        state.pressModifier('ctrl')
        state.pressModifier('ctrl')
        expect(state.modifierState()).toBe('ctrl')

        state.releaseModifier('ctrl')
        state.releaseModifier('ctrl')
        expect(state.modifierState()).toBe('')
    })

    test('通用失效通道：同值不通知', () => {
        const state = createInputState()
        let invalidations = 0
        state.subscribe(() => {
            invalidations += 1
        })

        state.pressModifier('ctrl')
        state.pressModifier('ctrl')
        expect(invalidations).toBe(1)

        state.releaseModifier('ctrl')
        state.releaseModifier('ctrl')
        state.clearModifiers()
        expect(invalidations).toBe(2)
    })

    test('命中变化：同值不通知，变化时带前后值', () => {
        const state = createInputState()
        const changes: HitChange[] = []
        state.subscribeHit((change) => changes.push(change))

        state.setPointerState({ x: 1, y: 2 }, { hit: 'node', targetId: 'n1' })
        expect(changes).toHaveLength(1)
        expect(changes[0]).toEqual({
            previous: { hit: 'none', targetId: undefined },
            current: { hit: 'node', targetId: 'n1' },
        })

        // 位置变了、命中没变：不走命中通道
        state.setPointerState({ x: 5, y: 6 }, { hit: 'node', targetId: 'n1' })
        expect(changes).toHaveLength(1)

        state.setPointerState({ x: 5, y: 6 }, { hit: 'edge', targetId: 'e1' })
        expect(changes).toHaveLength(2)
        expect(changes[1]?.previous).toEqual({ hit: 'node', targetId: 'n1' })
        expect(changes[1]?.current).toEqual({ hit: 'edge', targetId: 'e1' })
    })

    test('指针状态：三个字段都同值时不发通用通知', () => {
        const state = createInputState()
        let invalidations = 0
        state.subscribe(() => {
            invalidations += 1
        })

        state.setPointerState({ x: 1, y: 2 }, { hit: 'node', targetId: 'n1' })
        state.setPointerState({ x: 1, y: 2 }, { hit: 'node', targetId: 'n1' })
        expect(invalidations).toBe(1)

        state.setPointerState({ x: 2, y: 2 }, { hit: 'node', targetId: 'n1' })
        expect(invalidations).toBe(2)

        state.setPointerState({ x: 2, y: 2 }, { hit: 'edge', targetId: 'n1' })
        expect(invalidations).toBe(3)
    })

    test('重置命中保留位置', () => {
        const state = createInputState()
        state.setPointerState({ x: 10, y: 20 }, { hit: 'node', targetId: 'n1' })

        state.resetHit()

        expect(state.pointerState()).toEqual({
            position: { x: 10, y: 20 },
            hit: 'none',
            targetId: undefined,
        })
    })

    test('假设帧：补全此刻的命中与修饰键，键盘清掉自身那一位', () => {
        const state = createInputState()
        state.pressModifier('ctrl')
        state.setPointerState({ x: 0, y: 0 }, { hit: 'node', targetId: 'n1' })

        expect(state.completeEvent({ device: 'pointer', key: 'left', form: 'press' })).toEqual({
            device: 'pointer',
            key: 'left',
            form: 'press',
            hit: 'node',
            modifiers: 'ctrl',
        })
        expect(state.completeEvent({ device: 'pointer', form: 'move' })).toEqual({
            device: 'pointer',
            form: 'move',
            modifiers: 'ctrl',
        })
        expect(state.completeEvent({ device: 'pointer', form: 'hover' })).toEqual({
            device: 'pointer',
            form: 'hover',
            hit: 'node',
            id: 'n1',
            modifiers: 'ctrl',
        })
        expect(state.completeEvent({ device: 'pointer', form: 'wheel', delta: 16 })).toEqual({
            device: 'pointer',
            form: 'wheel',
            hit: 'node',
            modifiers: 'ctrl',
            delta: 16,
        })
        expect(state.completeEvent({ device: 'key', key: 'ctrl', form: 'press' })).toEqual({
            device: 'key',
            key: 'ctrl',
            form: 'press',
            hit: 'node',
            modifiers: '',
        })
    })

    test('单例：useInputState 复用同一实例', () => {
        expect(useInputState()).toBe(useInputState())
    })
})
