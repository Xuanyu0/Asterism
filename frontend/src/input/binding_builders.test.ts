/**
 * binding_builders 的单元测试：五类事件的缺省值与反馈透传。
 */

import { onHover, onKey, onMove, onPointer, onWheel } from './binding_builders'

import type { BindingUi } from './types'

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

    test('移动、悬停与滚轮：修饰键缺省「任意」', () => {
        expect(onMove({ run }).when).toEqual({ device: 'pointer', form: 'move', modifiers: '*' })
        expect(onHover({ run }).when).toEqual({ device: 'pointer', form: 'hover', hit: '*', modifiers: '*' })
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
        expect(onHover({ run, hit: 'node' }).when).toMatchObject({ hit: 'node' })
        expect(onWheel({ run }).when).not.toHaveProperty('delta')
    })

    test('反馈与回调原样透传', () => {
        const ui: BindingUi = { badge: { glyph: '⌫', tone: 'invalid' } }
        const callback = vi.fn()
        const binding = onKey('delete', 'press', { run: callback, ui })

        expect(binding.ui).toBe(ui)

        binding.run({ device: 'key', key: 'delete', form: 'press', hit: 'none', modifiers: '' })
        expect(callback).toHaveBeenCalledTimes(1)
    })

    test('不给反馈时 ui 为 undefined', () => {
        expect(onKey('a', 'press', { run }).ui).toBeUndefined()
        expect(onPointer('left', 'click', { run }).ui).toBeUndefined()
        expect(onMove({ run }).ui).toBeUndefined()
        expect(onHover({ run }).ui).toBeUndefined()
        expect(onWheel({ run }).ui).toBeUndefined()
    })
})
