/**
 * hint_badge 的单元测试：假设手势取首条命中、提示显示 / 隐藏、画布外、修饰键切换、
 * 惰性创建与复用、dispose 幂等、绑定表每次读取。
 */

import { onPointer } from '@/input/binding_builders'
import { createHintBadge } from './hint_badge'

import type { Binding, InputObservation } from '@/input/types'

const mocks = vi.hoisted(() => ({
    subscribe: vi.fn(),
    current: vi.fn(),
    listeners: [] as Array<(observation: InputObservation) => void>,
    unsubscribes: [] as Array<ReturnType<typeof vi.fn>>,
}))

vi.mock('@/input/input_state_notifier', () => ({
    useInputStateNotifier: () => ({
        subscribe: mocks.subscribe,
        current: mocks.current,
    }),
}))

function observation(overrides: Partial<InputObservation> = {}): InputObservation {
    return {
        position: { x: 100, y: 200 },
        hit: { kind: 'node', id: 'n1' },
        insideCanvas: true,
        modifiers: '',
        ...overrides,
    }
}

function emit(value: InputObservation): void {
    for (const listener of mocks.listeners) listener(value)
}

function badgeElement(): HTMLDivElement {
    return document.body.querySelector('div')!
}

describe('createHintBadge', () => {
    beforeEach(() => {
        document.body.innerHTML = ''

        mocks.listeners.length = 0
        mocks.unsubscribes.length = 0
        mocks.subscribe.mockReset()
        mocks.current.mockReset()
        mocks.current.mockReturnValue(null)

        mocks.subscribe.mockImplementation((listener: (value: InputObservation) => void) => {
            mocks.listeners.push(listener)
            const unsubscribe = vi.fn()
            mocks.unsubscribes.push(unsubscribe)
            return unsubscribe
        })
    })

    afterEach(() => {
        document.body.innerHTML = ''
    })

    test('命中声明提示的绑定显示字形；命中未声明提示的绑定隐藏', () => {
        const withHint = onPointer('left', 'press', {
            hitKind: 'node',
            modifiers: '',
            ui: { hint: { glyph: 'N' } },
            run: vi.fn(),
        })
        const withoutHint = onPointer('left', 'press', { hitKind: 'edge', modifiers: '', run: vi.fn() })
        const badge = createHintBadge(() => [withHint, withoutHint])

        emit(observation({ hit: { kind: 'node', id: 'n1' } }))
        expect(badgeElement().textContent).toBe('N')
        expect(badgeElement().style.display).toBe('block')
        expect(badgeElement().style.transform).toBe('translate3d(114px, 186px, 0)')

        emit(observation({ hit: { kind: 'edge', id: 'e1' } }))
        expect(badgeElement().style.display).toBe('none')

        badge.dispose()
    })

    test('构造即绘制：有缓存观测时不必等广播；无缓存时不创建元素', () => {
        const hint = onPointer('left', 'press', {
            hitKind: 'node',
            modifiers: '',
            ui: { hint: { glyph: '?' } },
            run: vi.fn(),
        })

        // 无缓存：构造不画
        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        createHintBadge(() => [hint]).dispose()
        expect(document.body.querySelectorAll('div')).toHaveLength(0)

        // 有缓存：构造即按当前观测画出
        mocks.current.mockReturnValue(observation({ hit: { kind: 'node', id: 'n1' } }))
        const badge = createHintBadge(() => [hint])
        expect(badgeElement().textContent).toBe('?')
        expect(badgeElement().style.display).toBe('block')

        badge.dispose()
    })

    test('指针在画布外时不显示，且不创建元素', () => {
        const withHint = onPointer('left', 'press', {
            hitKind: 'node',
            ui: { hint: { glyph: 'N' } },
            run: vi.fn(),
        })
        const badge = createHintBadge(() => [withHint])

        emit(observation({ insideCanvas: false }))

        expect(document.body.querySelector('div')).toBeNull()

        badge.dispose()
    })

    test('修饰键变化导致条件不同时，显示随之切换', () => {
        const plain = onPointer('left', 'press', {
            hitKind: 'node',
            modifiers: '',
            ui: { hint: { glyph: 'P' } },
            run: vi.fn(),
        })
        const shifted = onPointer('left', 'press', {
            hitKind: 'node',
            modifiers: 'shift',
            ui: { hint: { glyph: 'S', tone: 'invalid' } },
            run: vi.fn(),
        })
        const badge = createHintBadge(() => [plain, shifted])

        emit(observation({ modifiers: '' }))
        expect(badgeElement().textContent).toBe('P')
        const normalColor = badgeElement().style.color

        emit(observation({ modifiers: 'shift' }))
        expect(badgeElement().textContent).toBe('S')
        expect(badgeElement().style.color).not.toBe(normalColor)

        badge.dispose()
    })

    test('首次需要显示时惰性创建；隐藏后再次显示复用同一元素', () => {
        const withHint = onPointer('left', 'press', {
            hitKind: 'node',
            ui: { hint: { glyph: 'N' } },
            run: vi.fn(),
        })
        const badge = createHintBadge(() => [withHint])

        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        emit(observation())
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        const element = badgeElement()

        emit(observation({ insideCanvas: false }))
        expect(element.style.display).toBe('none')
        emit(observation())
        expect(element.style.display).toBe('block')
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(badgeElement()).toBe(element)

        badge.dispose()
    })

    test('绑定表每次读取：替换表后显示随之切换', () => {
        let table: readonly Binding[] = [
            onPointer('left', 'press', { hitKind: 'node', ui: { hint: { glyph: 'A' } }, run: vi.fn() }),
        ]
        const badge = createHintBadge(() => table)

        emit(observation())
        expect(badgeElement().textContent).toBe('A')

        table = [onPointer('left', 'press', { hitKind: 'node', ui: { hint: { glyph: 'B' } }, run: vi.fn() })]
        emit(observation())
        expect(badgeElement().textContent).toBe('B')

        badge.dispose()
    })

    test('重复 dispose 安全，元素从 body 移除、订阅解除', () => {
        const withHint = onPointer('left', 'press', {
            hitKind: 'node',
            ui: { hint: { glyph: 'N' } },
            run: vi.fn(),
        })
        const badge = createHintBadge(() => [withHint])
        emit(observation())
        expect(document.body.querySelectorAll('div')).toHaveLength(1)

        badge.dispose()
        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)

        expect(() => badge.dispose()).not.toThrow()
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)
    })
})
