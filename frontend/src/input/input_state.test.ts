/**
 * input_state 的单元测试：修饰键规范顺序、命中变化通道、条件补全与重置命中。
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

        state.setPointerState({ x: 1, y: 2 }, { kind: 'node', id: 'n1' })
        expect(changes).toHaveLength(1)
        expect(changes[0]).toEqual({
            previous: { kind: 'unknown' },
            current: { kind: 'node', id: 'n1' },
        })

        // 位置变了、命中没变：不走命中通道
        state.setPointerState({ x: 5, y: 6 }, { kind: 'node', id: 'n1' })
        expect(changes).toHaveLength(1)

        state.setPointerState({ x: 5, y: 6 }, { kind: 'edge', id: 'e1' })
        expect(changes).toHaveLength(2)
        expect(changes[1]?.previous).toEqual({ kind: 'node', id: 'n1' })
        expect(changes[1]?.current).toEqual({ kind: 'edge', id: 'e1' })
    })

    test('指针状态：位置与命中都同值时不发通用通知', () => {
        const state = createInputState()
        let invalidations = 0
        state.subscribe(() => {
            invalidations += 1
        })

        state.setPointerState({ x: 1, y: 2 }, { kind: 'node', id: 'n1' })
        state.setPointerState({ x: 1, y: 2 }, { kind: 'node', id: 'n1' })
        expect(invalidations).toBe(1)

        state.setPointerState({ x: 2, y: 2 }, { kind: 'node', id: 'n1' })
        expect(invalidations).toBe(2)

        state.setPointerState({ x: 2, y: 2 }, { kind: 'edge', id: 'n1' })
        expect(invalidations).toBe(3)
    })

    test('重置命中保留位置', () => {
        const state = createInputState()
        state.setPointerState({ x: 10, y: 20 }, { kind: 'node', id: 'n1' })

        state.resetHit()

        expect(state.pointerState()).toEqual({
            position: { x: 10, y: 20 },
            hit: { kind: 'unknown' },
        })
    })

    test('条件补全：命中种类取自已持有的命中，键盘清掉自身那一位', () => {
        const state = createInputState()
        state.pressModifier('ctrl')
        state.setPointerState({ x: 0, y: 0 }, { kind: 'node', id: 'n1' })

        expect(state.completePattern({ device: 'pointer', key: 'left', form: 'press' })).toEqual({
            device: 'pointer',
            key: 'left',
            form: 'press',
            hitKind: 'node',
            modifiers: 'ctrl',
        })
        expect(state.completePattern({ device: 'pointer', form: 'move' })).toEqual({
            device: 'pointer',
            form: 'move',
            modifiers: 'ctrl',
        })
        expect(state.completePattern({ device: 'pointer', form: 'hover' })).toEqual({
            device: 'pointer',
            form: 'hover',
            hitKind: 'node',
            modifiers: 'ctrl',
        })
        expect(state.completePattern({ device: 'pointer', form: 'wheel' })).toEqual({
            device: 'pointer',
            form: 'wheel',
            hitKind: 'node',
            modifiers: 'ctrl',
        })
        expect(state.completePattern({ device: 'key', key: 'ctrl', form: 'press' })).toEqual({
            device: 'key',
            key: 'ctrl',
            form: 'press',
            hitKind: 'node',
            modifiers: '',
        })
    })

    test('单例：useInputState 复用同一实例', () => {
        expect(useInputState()).toBe(useInputState())
    })
})
