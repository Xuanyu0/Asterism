/**
 * flash_feedback 的单元测试：实例隔离、单槽覆盖与淡出、指针跟随、画布内外的可见性、dispose 三件事与幂等。
 */

import { createFlashFeedback } from './flash_feedback'

import type { InputObservation, Point } from '@/input/types'

const mocks = vi.hoisted(() => ({
    subscribe: vi.fn(),
    listeners: [] as Array<(observation: InputObservation) => void>,
    unsubscribes: [] as Array<ReturnType<typeof vi.fn>>,
}))

vi.mock('@/input/input_state_notifier', () => ({
    useInputStateNotifier: () => ({
        subscribe: mocks.subscribe,
    }),
}))

function bodyTexts(): Array<string | null> {
    return Array.from(document.body.querySelectorAll('div')).map((node) => node.textContent)
}

function observation(position: Point): InputObservation {
    return { position, hit: { kind: 'unknown' }, insideCanvas: true, modifiers: '' }
}

describe('createFlashFeedback', () => {
    beforeEach(() => {
        document.body.innerHTML = ''
        vi.useFakeTimers()

        mocks.listeners.length = 0
        mocks.unsubscribes.length = 0
        mocks.subscribe.mockReset()

        mocks.subscribe.mockImplementation((listener: (observation: InputObservation) => void) => {
            mocks.listeners.push(listener)
            const unsubscribe = vi.fn()
            mocks.unsubscribes.push(unsubscribe)
            return unsubscribe
        })
    })

    afterEach(() => {
        vi.useRealTimers()
        document.body.innerHTML = ''
    })

    test('首次 show 惰性创建元素；单槽覆盖并重置计时，淡出两段与缺省 1 秒一致', () => {
        const feedback = createFlashFeedback()
        // 首次采样先于 show：可见性依赖“指针在画布内”
        mocks.listeners[0]!(observation({ x: 0, y: 0 }))
        expect(document.body.querySelectorAll('div')).toHaveLength(0)

        feedback.show('A', 300)
        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')
        expect(element.textContent).toBe('A')

        feedback.show('B')
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(element.textContent).toBe('B')

        // 旧的 300ms 清空计时已被覆盖；新的淡出在 800ms、清空在 1000ms
        vi.advanceTimersByTime(300)
        expect(element.textContent).toBe('B')
        vi.advanceTimersByTime(500)
        expect(element.style.opacity).toBe('0')
        vi.advanceTimersByTime(200)
        expect(element.textContent).toBe('')

        feedback.dispose()
    })

    test('显示期间跟随指针：订阅回调按观测载荷重算偏移', () => {
        const feedback = createFlashFeedback()
        // 首次采样先于 show：订阅回调即使元素未创建也会更新渲染坐标
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        feedback.show('X')

        const element = document.body.querySelector('div')!
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')

        mocks.listeners[0]!(observation({ x: 50, y: 60 }))

        expect(element.style.transform).toBe('translate3d(62px, 72px, 0)')

        feedback.dispose()
    })

    test('两实例互不干扰：各自的 show 与 dispose 只影响自己的元素', () => {
        const first = createFlashFeedback()
        const second = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 0, y: 0 }))
        mocks.listeners[1]!(observation({ x: 0, y: 0 }))

        first.show('A')
        expect(bodyTexts()).toEqual(['A'])

        second.show('B')
        expect(bodyTexts()).toEqual(['A', 'B'])

        first.dispose()
        expect(bodyTexts()).toEqual(['B'])

        second.dispose()
        expect(bodyTexts()).toEqual([])
    })

    test('dispose 退订、清计时器、移除元素；重复调用与 dispose 后 show 均安全', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 0, y: 0 }))
        feedback.show('hello')

        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(vi.getTimerCount()).toBe(2)

        feedback.dispose()

        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(vi.getTimerCount()).toBe(0)
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)

        expect(() => feedback.dispose()).not.toThrow()
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)

        feedback.show('again')
        expect(document.body.querySelectorAll('div')).toHaveLength(0)
    })

    test('指针移出画布：立即淡出，淡出结束清空；移回不复现', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        feedback.show('X')

        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')

        mocks.listeners[0]!({ ...observation({ x: -5, y: -5 }), insideCanvas: false })
        expect(element.style.opacity).toBe('0')
        expect(element.textContent).toBe('X')

        // 淡出中途移回：不复现
        mocks.listeners[0]!(observation({ x: 40, y: 50 }))
        expect(element.style.opacity).toBe('0')
        expect(element.textContent).toBe('X')

        vi.advanceTimersByTime(200)
        expect(element.textContent).toBe('')

        feedback.dispose()
    })

    test('指针在画布外时 show 不创建元素、不安排计时', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!({ ...observation({ x: 10, y: 20 }), insideCanvas: false })

        feedback.show('X')

        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(vi.getTimerCount()).toBe(0)

        feedback.dispose()
    })
})
