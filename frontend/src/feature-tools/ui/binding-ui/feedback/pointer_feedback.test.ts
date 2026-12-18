/**
 * 锚定指针反馈的单元测试：懒创建单例、单槽覆盖、指针跟随、画布内外可见性与选项行为。
 */

import type { InputObservation, Point } from '@/input/types'

const mocks = vi.hoisted(() => ({
    subscribe: vi.fn(),
    current: vi.fn(),
    listeners: [] as Array<(observation: InputObservation) => void>,
    unsubscribes: [] as Array<ReturnType<typeof vi.fn>>,
}))

const rendererMocks = vi.hoisted(() => ({
    onViewportChange: vi.fn(),
}))

vi.mock('@/input/input_state_notifier', () => ({
    useInputStateNotifier: () => ({
        subscribe: mocks.subscribe,
        current: mocks.current,
    }),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        onViewportChange: rendererMocks.onViewportChange,
    }),
}))

function installMocks(): void {
    document.body.innerHTML = ''
    vi.useFakeTimers()
    vi.resetModules()

    mocks.listeners.length = 0
    mocks.unsubscribes.length = 0
    mocks.subscribe.mockReset()
    mocks.current.mockReset()
    mocks.current.mockReturnValue(null)
    rendererMocks.onViewportChange.mockReset()

    mocks.subscribe.mockImplementation((listener: (observation: InputObservation) => void) => {
        mocks.listeners.push(listener)
        const unsubscribe = vi.fn()
        mocks.unsubscribes.push(unsubscribe)
        return unsubscribe
    })
}

function observation(position: Point, insideCanvas = true): InputObservation {
    return { position, hit: { kind: 'unknown' }, insideCanvas, modifiers: '' }
}

function textSlotOf(element: Element): HTMLSpanElement {
    return element.querySelector('span')!
}

describe('锚定指针反馈', () => {
    beforeEach(installMocks)

    afterEach(() => {
        vi.useRealTimers()
        document.body.innerHTML = ''
    })

    test('仅 import 模块不创建实例、不订阅、不写 DOM、不订阅视口', async () => {
        await import('./pointer_feedback')

        expect(mocks.subscribe).not.toHaveBeenCalled()
        expect(mocks.current).not.toHaveBeenCalled()
        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(vi.getTimerCount()).toBe(0)
        expect(rendererMocks.onViewportChange).not.toHaveBeenCalled()
    })

    test('首次 presentPointerFeedback 读取缓存观测并立即显示', async () => {
        mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('X')

        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')
        expect(element.textContent).toBe('X')
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')
        expect(mocks.subscribe).toHaveBeenCalledTimes(1)

        disposePointerFeedback()
    })

    test('构造时读取缓存的最近观测：首次 show 无需后续通知即可显示', async () => {
        mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('X')

        const element = document.body.querySelector('div')!
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')

        disposePointerFeedback()
    })

    test('presentPointerFeedback 懒创建并复用单实例；释放幂等；释放后再次发送重建', async () => {
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        expect(() => disposePointerFeedback()).not.toThrow()

        presentPointerFeedback('A')
        expect(mocks.subscribe).toHaveBeenCalledTimes(1)
        expect(document.body.querySelectorAll('div')).toHaveLength(0)

        // 收到画布内观测后复用同一实例并按最新观测定位
        mocks.listeners[0]!(observation({ x: 10, y: 20 }))
        presentPointerFeedback('B', 'red')
        const element = document.body.querySelector('div')!
        expect(element.textContent).toBe('B')
        expect(element.style.color).toBe('red')

        presentPointerFeedback('C')
        expect(mocks.subscribe).toHaveBeenCalledTimes(1)
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(element.textContent).toBe('C')
        expect(element.style.color).toBe('')

        disposePointerFeedback()
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)
        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(vi.getTimerCount()).toBe(0)

        disposePointerFeedback()
        expect(mocks.unsubscribes[0]).toHaveBeenCalledTimes(1)

        presentPointerFeedback('D')
        expect(mocks.subscribe).toHaveBeenCalledTimes(2)
        mocks.listeners[1]!(observation({ x: 50, y: 60 }))
        presentPointerFeedback('E')
        expect(document.body.querySelectorAll('div')).toHaveLength(1)
        expect(document.body.querySelector('div')!.textContent).toBe('E')
        expect(document.body.querySelector('div')!.style.transform).toBe('translate3d(62px, 72px, 0)')

        disposePointerFeedback()
    })

    test('单槽覆盖并重置计时，缺省 800ms 保持 + 200ms 淡出', async () => {
        mocks.current.mockReturnValue(observation({ x: 0, y: 0 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('A')
        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')
        expect(element.textContent).toBe('A')
        expect(element.className).toContain('text-slate-500')
        expect(element.style.transitionDuration).toBe('200ms')
        expect(textSlotOf(element).style.transform).toBe('translateY(0px)')

        vi.advanceTimersByTime(500)
        presentPointerFeedback('B')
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

        disposePointerFeedback()
    })

    test('显示期间跟随指针：订阅回调按观测载荷重算偏移', async () => {
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')
        mocks.current.mockReturnValue(observation({ x: 0, y: 0 }))
        presentPointerFeedback('X')

        const element = document.body.querySelector('div')!
        expect(element.style.transform).toBe('translate3d(12px, 12px, 0)')

        mocks.listeners[0]!(observation({ x: 50, y: 60 }))

        expect(element.style.transform).toBe('translate3d(62px, 72px, 0)')
        expect(rendererMocks.onViewportChange).not.toHaveBeenCalled()

        disposePointerFeedback()
    })

    test('指针移出画布：立即淡出，淡出结束清空；移回不复现', async () => {
        mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')
        presentPointerFeedback('X')

        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')

        mocks.listeners[0]!(observation({ x: -5, y: -5 }, false))
        expect(element.style.opacity).toBe('0')
        expect(element.textContent).toBe('X')

        // 淡出中途移回：不复现
        mocks.listeners[0]!(observation({ x: 40, y: 50 }))
        expect(element.style.opacity).toBe('0')
        expect(element.textContent).toBe('X')

        vi.advanceTimersByTime(200)
        expect(element.textContent).toBe('')

        disposePointerFeedback()
    })

    test('指针在画布外时 show 不创建元素、不安排计时', async () => {
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')
        mocks.current.mockReturnValue(observation({ x: 10, y: 20 }, false))

        presentPointerFeedback('X')

        expect(document.body.querySelectorAll('div')).toHaveLength(0)
        expect(vi.getTimerCount()).toBe(0)

        disposePointerFeedback()
    })

    test('holdMs = 0：立刻开始淡出段，经淡出段时长过渡后清空', async () => {
        mocks.current.mockReturnValue(observation({ x: 0, y: 0 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('A', undefined, { holdMs: 0 })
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

        disposePointerFeedback()
    })

    test('holdMs / fadeMs / offsetPx / fontSizePx 按本次选项生效，下次缺省调用回落默认值', async () => {
        mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('X', undefined, { holdMs: 300, fadeMs: 100, offsetPx: 30, fontSizePx: 18 })
        const element = document.body.querySelector('div')!
        expect(element.style.transform).toBe('translate3d(40px, 50px, 0)')
        expect(element.style.transitionDuration).toBe('100ms')
        expect(element.style.fontSize).toBe('18px')

        vi.advanceTimersByTime(299)
        expect(element.style.opacity).toBe('1')
        vi.advanceTimersByTime(1)
        expect(element.style.opacity).toBe('0')
        vi.advanceTimersByTime(99)
        expect(element.textContent).toBe('X')
        vi.advanceTimersByTime(1)
        expect(element.textContent).toBe('')

        presentPointerFeedback('Y')
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')
        expect(element.style.transitionDuration).toBe('200ms')
        expect(element.style.fontSize).toBe('12px')
        vi.advanceTimersByTime(799)
        expect(element.style.opacity).toBe('1')
        vi.advanceTimersByTime(1)
        expect(element.style.opacity).toBe('0')

        disposePointerFeedback()
    })

    test('textColor 写入行内颜色；下一次缺省调用清除行内颜色', async () => {
        mocks.current.mockReturnValue(observation({ x: 0, y: 0 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('A', 'red')
        const element = document.body.querySelector('div')!
        expect(element.style.color).toBe('red')

        presentPointerFeedback('B')
        expect(element.style.color).toBe('')

        disposePointerFeedback()
    })

    test('上一条的选项不泄漏到下一次 show', async () => {
        mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
        const { presentPointerFeedback, disposePointerFeedback } = await import('./pointer_feedback')

        presentPointerFeedback('A', 'red', { holdMs: 0, fadeMs: 200, offsetPx: 30 })

        presentPointerFeedback('B')
        const element = document.body.querySelector('div')!
        expect(element.style.opacity).toBe('1')
        expect(element.style.color).toBe('')
        expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')
        expect(textSlotOf(element).style.transform).toBe('translateY(0px)')
        expect(element.style.transitionDuration).toBe('200ms')

        mocks.listeners[0]!(observation({ x: 50, y: 60 }))
        expect(element.style.transform).toBe('translate3d(62px, 72px, 0)')

        vi.advanceTimersByTime(799)
        expect(element.style.opacity).toBe('1')
        vi.advanceTimersByTime(1)
        expect(element.style.opacity).toBe('0')

        disposePointerFeedback()
    })
})
