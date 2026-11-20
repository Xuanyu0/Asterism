/**
 * input_state 的单元测试：修饰键规范顺序、写入后广播带载荷观测、insideCanvas、条件补全、重置命中与单例。
 */

import { createInputState, useInputState } from './input_state'
import { useInputStateNotifier } from './input_state_notifier'

import type { InputObservation } from './types'

describe('input_state', () => {
    let observations: InputObservation[]
    let unsubscribe: () => void

    beforeEach(() => {
        observations = []
        unsubscribe = useInputStateNotifier().subscribe((value) => observations.push(value))
    })

    afterEach(() => {
        unsubscribe()
    })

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

    test('修饰键：重复按下 / 松开是空操作，空操作不广播', () => {
        const state = createInputState()

        state.pressModifier('ctrl')
        state.pressModifier('ctrl')
        expect(state.modifierState()).toBe('ctrl')
        expect(observations).toHaveLength(1)

        state.releaseModifier('ctrl')
        state.releaseModifier('ctrl')
        expect(state.modifierState()).toBe('')
        expect(observations).toHaveLength(2)
    })

    test('写入后广播完整观测：含当前修饰键、位置、命中与 insideCanvas', () => {
        const state = createInputState()
        state.pressModifier('ctrl')
        state.setPointerState({ x: 1, y: 2 }, { kind: 'node', id: 'n1' }, true)

        expect(observations[observations.length - 1]).toEqual({
            position: { x: 1, y: 2 },
            hit: { kind: 'node', id: 'n1' },
            insideCanvas: true,
            modifiers: 'ctrl',
        })
    })

    test('三项都同值时跳过写入与广播；insideCanvas 变化也算不同', () => {
        const state = createInputState()

        state.setPointerState({ x: 1, y: 2 }, { kind: 'node', id: 'n1' }, true)
        state.setPointerState({ x: 1, y: 2 }, { kind: 'node', id: 'n1' }, true) // 全同 → 跳过
        expect(observations).toHaveLength(1)

        state.setPointerState({ x: 2, y: 2 }, { kind: 'node', id: 'n1' }, true) // 位置变
        state.setPointerState({ x: 2, y: 2 }, { kind: 'edge', id: 'n1' }, true) // 命中变
        state.setPointerState({ x: 2, y: 2 }, { kind: 'edge', id: 'n1' }, false) // insideCanvas 变
        expect(observations).toHaveLength(4)
        expect(observations[observations.length - 1]?.insideCanvas).toBe(false)
    })

    test('画布空白与画布外：命中同为 unknown，靠 insideCanvas 区分', () => {
        const state = createInputState()

        state.setPointerState({ x: 5, y: 5 }, { kind: 'unknown' }, true)
        expect(observations[observations.length - 1]).toMatchObject({
            hit: { kind: 'unknown' },
            insideCanvas: true,
        })

        state.setPointerState({ x: 500, y: 5 }, { kind: 'unknown' }, false)
        expect(observations[observations.length - 1]).toMatchObject({
            hit: { kind: 'unknown' },
            insideCanvas: false,
        })
    })

    test('markPointerOutside：命中已为 unknown 时仍广播，把画布内外翻假', () => {
        const state = createInputState()
        state.setPointerState({ x: 10, y: 20 }, { kind: 'unknown' }, true)
        const before = observations.length

        state.markPointerOutside()

        expect(observations).toHaveLength(before + 1)
        expect(observations[observations.length - 1]).toMatchObject({
            position: { x: 10, y: 20 },
            hit: { kind: 'unknown' },
            insideCanvas: false,
        })

        // 已经在外且无命中：再次标记是空操作
        state.markPointerOutside()
        expect(observations).toHaveLength(before + 1)
    })

    test('resetHit 保留位置与 insideCanvas，且照常广播', () => {
        const state = createInputState()
        state.setPointerState({ x: 10, y: 20 }, { kind: 'node', id: 'n1' }, true)
        const before = observations.length

        state.resetHit()

        expect(state.pointerState()).toEqual({
            position: { x: 10, y: 20 },
            hit: { kind: 'unknown' },
            insideCanvas: true,
        })
        expect(observations).toHaveLength(before + 1)
        expect(observations[observations.length - 1]?.hit).toEqual({ kind: 'unknown' })

        // 命中已是 unknown 时为空操作，不广播
        state.resetHit()
        expect(observations).toHaveLength(before + 1)
    })

    test('条件补全：命中种类取自已持有的命中，键盘清掉自身那一位', () => {
        const state = createInputState()
        state.pressModifier('ctrl')
        state.setPointerState({ x: 0, y: 0 }, { kind: 'node', id: 'n1' }, true)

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
