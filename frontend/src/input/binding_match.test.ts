/**
 * binding_match 的单元测试：通配对称、按键相等、修饰键缺省精确。
 */

import { matches, overlaps } from './binding_match'

import type { EventPattern } from './types'

const keyA: EventPattern = { device: 'key', key: 'a', form: 'press', hitKind: '*', modifiers: '' }

describe('binding_match', () => {
    test('匹配：命中种类与修饰键通配放行，否则相等', () => {
        const pattern: EventPattern = {
            device: 'pointer',
            key: 'left',
            form: 'press',
            hitKind: 'node',
            modifiers: 'ctrl',
        }

        expect(
            matches(pattern, { device: 'pointer', key: 'left', form: 'press', hitKind: 'node', modifiers: 'ctrl' }),
        ).toBe(true)
        expect(
            matches(pattern, { device: 'pointer', key: 'left', form: 'press', hitKind: 'edge', modifiers: 'ctrl' }),
        ).toBe(false)
        expect(
            matches(pattern, { device: 'pointer', key: 'left', form: 'press', hitKind: 'node', modifiers: 'alt' }),
        ).toBe(false)
        expect(
            matches(pattern, { device: 'pointer', key: 'left', form: 'press', hitKind: 'node', modifiers: '' }),
        ).toBe(false)

        const wildcard: EventPattern = { device: 'pointer', form: 'wheel', hitKind: '*', modifiers: '*' }
        expect(matches(wildcard, { device: 'pointer', form: 'wheel', hitKind: 'edge', modifiers: 'shift' })).toBe(true)
    })

    test('匹配：带按键的变体必须按键相等', () => {
        expect(matches(keyA, keyA)).toBe(true)
        expect(matches(keyA, { ...keyA, key: 'b' })).toBe(false)
        // 设备 / 形态不同也一律不匹配
        expect(matches(keyA, { ...keyA, form: 'release' })).toBe(false)
        expect(matches(keyA, { device: 'pointer', key: 'left', form: 'press', hitKind: '*', modifiers: '' })).toBe(
            false,
        )
    })

    test('重叠：两个通配互相重叠', () => {
        const a: EventPattern = { device: 'key', key: 'a', form: 'press', hitKind: '*', modifiers: '*' }
        const b: EventPattern = { device: 'key', key: 'a', form: 'press', hitKind: '*', modifiers: '*' }

        expect(overlaps(a, b)).toBe(true)
    })

    test('重叠：通配与具体重叠，具体值不同则不重叠', () => {
        const wildcard: EventPattern = { device: 'pointer', form: 'hover', hitKind: '*', modifiers: '*' }
        const concrete: EventPattern = { device: 'pointer', form: 'hover', hitKind: 'node', modifiers: 'ctrl' }

        expect(overlaps(wildcard, concrete)).toBe(true)
        expect(overlaps(concrete, wildcard)).toBe(true)

        const otherModifiers: EventPattern = { ...concrete, modifiers: 'alt' }
        expect(overlaps(concrete, otherModifiers)).toBe(false)

        const otherHit: EventPattern = { ...concrete, hitKind: 'edge' }
        expect(overlaps(concrete, otherHit)).toBe(false)
    })

    test('重叠：键盘没有通配按键', () => {
        expect(overlaps(keyA, { ...keyA, key: 'b' })).toBe(false)
        expect(overlaps(keyA, { ...keyA })).toBe(true)
    })

    test('重叠：两个维度各自通配的交叉组合仍重叠', () => {
        // 互为反例：a 命中具体、修饰键通配；b 命中通配、修饰键具体——两个方向都不 matches，却实际重叠
        const hitConcrete: EventPattern = {
            device: 'pointer',
            key: 'left',
            form: 'press',
            hitKind: 'node',
            modifiers: '*',
        }
        const modifiersConcrete: EventPattern = {
            device: 'pointer',
            key: 'left',
            form: 'press',
            hitKind: '*',
            modifiers: 'ctrl',
        }

        expect(overlaps(hitConcrete, modifiersConcrete)).toBe(true)
        expect(overlaps(modifiersConcrete, hitConcrete)).toBe(true)
    })

    test('重叠：移动与滚轮不重叠', () => {
        expect(
            overlaps(
                { device: 'pointer', form: 'move', modifiers: '*' },
                { device: 'pointer', form: 'wheel', hitKind: '*', modifiers: '*' },
            ),
        ).toBe(false)
    })

    test('移动没有命中维度：不与悬停重叠，也不因命中而失去匹配', () => {
        const move: EventPattern = { device: 'pointer', form: 'move', modifiers: '*' }
        const hover: EventPattern = { device: 'pointer', form: 'hover', hitKind: 'node', modifiers: '*' }

        expect(overlaps(move, hover)).toBe(false)
        expect(matches(move, { device: 'pointer', form: 'move', modifiers: '' })).toBe(true)
        // 修饰键仍是精确比较：具体值与具体值不同则不匹配
        expect(matches({ ...move, modifiers: '' }, { device: 'pointer', form: 'move', modifiers: 'ctrl' })).toBe(false)
    })

    test('重叠：设备或形态不同不重叠', () => {
        const press: EventPattern = { device: 'pointer', key: 'left', form: 'press', hitKind: '*', modifiers: '*' }
        const release: EventPattern = { ...press, form: 'release' }

        expect(overlaps(press, release)).toBe(false)
        expect(overlaps(press, { device: 'key', key: 'left', form: 'press', hitKind: '*', modifiers: '*' })).toBe(false)
    })
})
