/**
 * flash_feedback 的单元测试：实例隔离、单槽覆盖与淡出、选项行为、指针跟随、画布内外的可见性、dispose 与幂等。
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

    test('首次 show 惰性创建元素；单槽覆盖并重置计时，缺省 800ms 保持 + 200ms 淡出', () => {
        const feedback = createFlashFeedback()
        // 首次采样先于 show：可见性依赖“指针在画布内”
        mocks.listeners[0]!(observation({ x: 0, y: 0 }))
        expect(document.body.querySelectorAll('div')).toHaveLength(0)

        feedback.show('A')
        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')
        expect(element.textContent).toBe('A')
        expect(element.className).toContain('text-slate-500')
        expect(element.style.transitionDuration).toBe('200ms')
        expect(element.className).not.toContain('duration-200')

        vi.advanceTimersByTime(500)
        feedback.show('B')
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(element.textContent).toBe('B')
        expect(element.style.opacity).toBe('1')

        // 旧的清除计时已被覆盖；新的淡出在 800ms、清空在 1000ms
        vi.advanceTimersByTime(799)
        expect(element.style.opacity).toBe('1')
        expect(element.textContent).toBe('B')
        vi.advanceTimersByTime(1)
        expect(element.style.opacity).toBe('0')
        vi.advanceTimersByTime(200)
        expect(element.textContent).toBe('')

        feedback.dispose()
    })

    test('fadeOutImmediately：0ms 开始淡出段，经淡出段时长过渡后清空', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 0, y: 0 }))

        feedback.show('A', { fadeOutImmediately: true })
        const element = document.body.querySelector('div')!
        // 不直接同帧跳变：show 当刻仍为不透明，淡出在 0ms 计时开始
        expect(element.style.opacity).toBe('1')
        expect(element.style.transitionDuration).toBe('200ms')
        expect(element.textContent).toBe('A')

        vi.advanceTimersByTime(0)
        expect(element.style.opacity).toBe('0')
        expect(element.textContent).toBe('A')

        vi.advanceTimersByTime(199)
        expect(element.textContent).toBe('A')
        vi.advanceTimersByTime(1)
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

    test('不跟随指针：按触发当刻位置锚定，指针移动不改位置', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        feedback.show('X', { followPointer: false })

        const element = document.body.querySelector('div')!
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')

        mocks.listeners[0]!(observation({ x: 50, y: 60 }))

        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')

        // 订阅回调仍在更新最近观测：再以缺省选项 show 时按最新坐标定位
        feedback.show('Y')
        expect(element.style.transform).toBe('translate3d(62px, 72px, 0)')

        feedback.dispose()
    })

    test('不跟随指针：指针移出画布不提前结束，按时长走完', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        feedback.show('X', { followPointer: false })

        const element = document.body.querySelector('div')!

        mocks.listeners[0]!({ ...observation({ x: -5, y: -5 }), insideCanvas: false })
        expect(element.style.opacity).toBe('1')
        expect(element.textContent).toBe('X')

        vi.advanceTimersByTime(800)
        expect(element.style.opacity).toBe('0')
        expect(element.textContent).toBe('X')
        vi.advanceTimersByTime(200)
        expect(element.textContent).toBe('')

        feedback.dispose()
    })

    test('向上浮动：元素位于指针上方，位置形态与向下定位不同', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        feedback.show('X', { floatUp: true })

        const element = document.body.querySelector('div')!
        expect(element.style.transform).toBe('translate3d(22px, 8px, 0) translateY(-100%)')

        mocks.listeners[0]!(observation({ x: 50, y: 60 }))

        expect(element.style.transform).toBe('translate3d(62px, 48px, 0) translateY(-100%)')

        feedback.dispose()
    })

    test('textColor 写入行内颜色；下一次缺省调用清除行内颜色', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 0, y: 0 }))

        feedback.show('A', { textColor: 'red' })
        const element = document.body.querySelector('div')!
        expect(element.style.color).toBe('red')

        feedback.show('B')
        expect(element.style.color).toBe('')

        feedback.dispose()
    })

    test('上一条的选项不泄漏到下一次 show', () => {
        const feedback = createFlashFeedback()
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))

        feedback.show('A', {
            followPointer: false,
            floatUp: true,
            textColor: 'red',
            fadeOutImmediately: true,
        })

        feedback.show('B')
        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')
        expect(element.style.color).toBe('')
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')

        mocks.listeners[0]!(observation({ x: 50, y: 60 }))
        expect(element.style.transform).toBe('translate3d(62px, 72px, 0)')

        vi.advanceTimersByTime(799)
        expect(element.style.opacity).toBe('1')
        vi.advanceTimersByTime(1)
        expect(element.style.opacity).toBe('0')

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

    test('指针移出画布（跟随）：立即淡出，淡出结束清空；移回不复现', () => {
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

describe('共享反馈入口', () => {
    beforeEach(() => {
        document.body.innerHTML = ''
        vi.useFakeTimers()
        vi.resetModules()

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

    test('仅 import 模块不创建实例、不订阅、不写 DOM', async () => {
        await import('./flash_feedback')

        expect(mocks.subscribe).not.toHaveBeenCalled()
        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('presentFeedback 懒创建并复用单实例；释放幂等；释放后再次发送重建', async () => {
        const { presentFeedback, disposeFeedback } = await import('./flash_feedback')

        expect(() => disposeFeedback()).not.toThrow()

        presentFeedback('A')
        expect(mocks.subscribe).toHaveBeenCalledTimes(1)
        // 首次发送在收到画布内观测前不显示；后续发送复用同一实例并按最新观测定位
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        presentFeedback('B', { textColor: 'red' })
        const element = document.body.querySelector('div')!
        expect(element.textContent).toBe('B')
        expect(element.style.color).toBe('red')

        presentFeedback('C')
        expect(mocks.subscribe).toHaveBeenCalledTimes(1)
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(element.textContent).toBe('C')
        expect(element.style.color).toBe('')

        disposeFeedback()
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)
        expect(document.body.querySelectorAll('div')).toHaveLength(0)

        disposeFeedback()
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)

        presentFeedback('D')
        expect(mocks.subscribe).toHaveBeenCalledTimes(2)
        mocks.listeners[1]!(observation({ x: 50, y: 60 }))
        presentFeedback('E')
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(document.body.querySelector('div')!.textContent).toBe('E')
        expect(document.body.querySelector('div')!.style.transform).toBe('translate3d(62px, 72px, 0)')

        disposeFeedback()
    })
})
