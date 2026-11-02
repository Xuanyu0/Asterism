/**
 * binding_builders 的单元测试：四类事件的缺省值与提示透传。
 */

import { onKey, onMove, onPointer, onWheel } from './binding_builders'

const run = (): void => {}

describe('binding_builders', () => {
    test('键盘：修饰键缺省「不按」、命中缺省「任意」', () => {
        expect(onKey('a', 'press', { run }).when).toEqual({
            device: 'key',
            key: 'a',
            form: 'press',
            hit: '*',
            modifiers: '',
        })
    })

    test('指针按键：与键盘同缺省，中止形态可用 onPointer 声明', () => {
        expect(onPointer('left', 'click', { run }).when).toEqual({
            device: 'pointer',
            key: 'left',
            form: 'click',
            hit: '*',
            modifiers: '',
        })
        expect(onPointer('right', 'abort', { run }).when).toMatchObject({ key: 'right', form: 'abort' })
    })

    test('移动与滚轮：修饰键缺省「任意」', () => {
        expect(onMove({ run }).when).toEqual({ device: 'pointer', form: 'move', hit: '*', modifiers: '*' })
        expect(onWheel({ run }).when).toEqual({ device: 'pointer', form: 'wheel', hit: '*', modifiers: '*' })
    })

    test('显式修饰键与命中覆盖缺省；滚轮模式不带 delta', () => {
        expect(onKey('q', 'press', { run, modifiers: '*', hit: 'node' }).when).toEqual({
            device: 'key',
            key: 'q',
            form: 'press',
            hit: 'node',
            modifiers: '*',
        })
        expect(onMove({ run, modifiers: 'ctrl' }).when).toMatchObject({ modifiers: 'ctrl' })
        expect(onWheel({ run }).when).not.toHaveProperty('delta')
    })

    test('提示与回调原样透传', () => {
        const hint = { glyph: '⌫', tone: 'invalid' as const }
        const binding = onKey('delete', 'press', { run, hint })

        expect(binding.hint).toBe(hint)
        expect(binding.run).toBe(run)
    })
})
