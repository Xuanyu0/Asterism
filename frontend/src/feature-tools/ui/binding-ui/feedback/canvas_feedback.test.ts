/**
 * 锚定画布反馈的单元测试：多实例独立、模型锚定与视口重投影、上浮、自动销毁与显式释放。
 */

import { createCanvasFeedback, presentCanvasFeedback } from './canvas_feedback'

import type { InputObservation, Point } from '@/input/types'

const mocks = vi.hoisted(() => ({
    subscribe: vi.fn(),
    current: vi.fn(),
}))

const rendererMocks = vi.hoisted(() => ({
    toModelPosition: vi.fn((point: Point) => point),
    toRenderedPosition: vi.fn((point: Point) => point),
    onViewportChange: vi.fn(),
    viewportListeners: [] as Array<() => void>,
    viewportUnsubscribes: [] as Array<ReturnType<typeof vi.fn>>,
}))

vi.mock('@/input/input_state_notifier', () => ({
    useInputStateNotifier: () => ({
        subscribe: mocks.subscribe,
        current: mocks.current,
    }),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        toModelPosition: rendererMocks.toModelPosition,
        toRenderedPosition: rendererMocks.toRenderedPosition,
        onViewportChange: rendererMocks.onViewportChange,
    }),
}))

function observation(position: Point, insideCanvas = true): InputObservation {
    return { position, hit: { kind: 'unknown' }, insideCanvas, modifiers: '' }
}

function bodyTexts(): Array<string | null> {
    return Array.from(document.body.querySelectorAll('div')).map((node) => node.textContent)
}

function textSlotOf(element: Element): HTMLSpanElement {
    return element.querySelector('span')!
}

beforeEach(() => {
    document.body.innerHTML = ''
    vi.useFakeTimers()

    mocks.subscribe.mockReset()
    mocks.subscribe.mockReturnValue(vi.fn())
    mocks.current.mockReset()
    mocks.current.mockReturnValue(null)

    rendererMocks.toModelPosition.mockReset()
    rendererMocks.toModelPosition.mockImplementation((point: Point) => point)
    rendererMocks.toRenderedPosition.mockReset()
    rendererMocks.toRenderedPosition.mockImplementation((point: Point) => point)
    rendererMocks.onViewportChange.mockReset()
    rendererMocks.viewportListeners.length = 0
    rendererMocks.viewportUnsubscribes.length = 0
    rendererMocks.onViewportChange.mockImplementation((listener: () => void) => {
        rendererMocks.viewportListeners.push(listener)
        const unsubscribe = vi.fn()
        rendererMocks.viewportUnsubscribes.push(unsubscribe)
        return unsubscribe
    })
})

afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
})

test('实例构造不创建 DOM、不订阅输入或视口、不读观测', () => {
    createCanvasFeedback()

    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(mocks.subscribe).not.toHaveBeenCalled()
    expect(mocks.current).not.toHaveBeenCalled()
    expect(rendererMocks.onViewportChange).not.toHaveBeenCalled()
})

test('多条实例互不干扰：同时显示多条，同位置重叠不做堆叠', () => {
    mocks.current.mockReturnValue(observation({ x: 0, y: 0 }))
    const first = createCanvasFeedback()
    const second = createCanvasFeedback()

    first.show('A')
    second.show('B')

    expect(bodyTexts()).toEqual(['A', 'B'])
    const elements = document.body.querySelectorAll('div')
    expect(elements[0]!.style.transform).toBe('translate3d(12px, 12px, 0)')
    expect(elements[1]!.style.transform).toBe('translate3d(12px, 12px, 0)')

    first.dispose()
    expect(bodyTexts()).toEqual(['B'])

    second.dispose()
    expect(bodyTexts()).toEqual([])
})

test('模型锚定与视口重投影：偏移与字号按屏幕像素保持，不订阅输入通知', () => {
    rendererMocks.toModelPosition.mockReturnValue({ x: 110, y: 220 })
    rendererMocks.toRenderedPosition.mockReturnValue({ x: 30, y: 40 })
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()

    feedback.show('X', undefined, { offsetPx: 5, fontSizePx: 18 })

    const element = document.body.querySelector('div')!
    expect(rendererMocks.toModelPosition).toHaveBeenCalledWith({ x: 10, y: 20 })
    expect(rendererMocks.toRenderedPosition).toHaveBeenCalledWith({ x: 110, y: 220 })
    expect(rendererMocks.onViewportChange).toHaveBeenCalledTimes(1)
    expect(element.style.transform).toBe('translate3d(35px, 45px, 0)')
    expect(element.style.fontSize).toBe('18px')
    expect(mocks.subscribe).not.toHaveBeenCalled()

    // 指针观测变化不影响已锁定模型锚点
    mocks.current.mockReturnValue(observation({ x: 50, y: 60 }))
    rendererMocks.toRenderedPosition.mockReturnValue({ x: -10, y: 20 })
    rendererMocks.viewportListeners[0]!()

    expect(rendererMocks.toRenderedPosition).toHaveBeenLastCalledWith({ x: 110, y: 220 })
    expect(element.style.transform).toBe('translate3d(-5px, 25px, 0)')
    expect(element.style.fontSize).toBe('18px')

    feedback.dispose()
})

test('模型锚点移出视口不提前结束，按时长走完并自动销毁', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()
    feedback.show('X')

    rendererMocks.toRenderedPosition.mockReturnValue({ x: -9999, y: -9999 })
    rendererMocks.viewportListeners[0]!()

    const element = document.body.querySelector('div')!
    expect(element.style.opacity).toBe('1')
    expect(element.textContent).toBe('X')

    vi.advanceTimersByTime(800)
    expect(element.style.opacity).toBe('0')
    expect(element.textContent).toBe('X')
    vi.advanceTimersByTime(200)
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
})

test('向上浮动：按给定距离与时长移动，结束后停在终点', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()

    feedback.show('X', undefined, { floatUpPx: 24, floatUpMs: 300, holdMs: 0, fadeMs: 600 })

    const element = document.body.querySelector('div')!
    const textSlot = textSlotOf(element)
    expect(textSlot.style.transform).toBe('translateY(-24px)')
    expect(textSlot.style.transitionProperty).toBe('transform')
    expect(textSlot.style.transitionDuration).toBe('300ms')
    expect(textSlot.style.transitionTimingFunction).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(element.style.transitionDuration).toBe('600ms')

    vi.advanceTimersByTime(300)
    expect(textSlot.style.transform).toBe('translateY(-24px)')
    expect(element.textContent).toBe('X')

    vi.advanceTimersByTime(300)
    expect(element.textContent).toBe('')
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
})

test('未同时提供浮动距离与时间：不启用上浮动效', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()

    feedback.show('X', undefined, { floatUpPx: 24 })

    const element = document.body.querySelector('div')!
    expect(textSlotOf(element).style.transform).toBe('translateY(0px)')

    feedback.dispose()
})

test('自动销毁：DOM 移除、视口退订、计时器清零，销毁后 show 无操作', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()
    feedback.show('X')

    expect(document.body.querySelectorAll('div')).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(2)
    expect(rendererMocks.viewportUnsubscribes[0]).not.toHaveBeenCalled()

    vi.advanceTimersByTime(800)
    expect(document.body.querySelectorAll('div')).toHaveLength(1)
    vi.advanceTimersByTime(200)

    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(rendererMocks.viewportUnsubscribes[0]).toHaveBeenCalledTimes(1)

    feedback.show('again')
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(rendererMocks.onViewportChange).toHaveBeenCalledTimes(1)
    expect(rendererMocks.toModelPosition).toHaveBeenCalledTimes(1)
})

test('显式 dispose 提前结束且幂等，不与自动销毁重复执行', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()
    feedback.show('X')

    feedback.dispose()
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(rendererMocks.viewportUnsubscribes[0]).toHaveBeenCalledTimes(1)

    expect(() => feedback.dispose()).not.toThrow()
    expect(rendererMocks.viewportUnsubscribes[0]).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(2000)
    expect(rendererMocks.viewportUnsubscribes[0]).toHaveBeenCalledTimes(1)

    feedback.show('after dispose')
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
})

test('实例内再次 show 单槽覆盖并重置选项、计时与模型锚点', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))
    const feedback = createCanvasFeedback()

    feedback.show('A', 'red', { holdMs: 300, fadeMs: 100, offsetPx: 30, fontSizePx: 18 })
    const element = document.body.querySelector('div')!
    expect(element.textContent).toBe('A')
    expect(element.style.color).toBe('red')
    expect(element.style.transform).toBe('translate3d(40px, 50px, 0)')
    expect(element.style.fontSize).toBe('18px')
    expect(element.style.transitionDuration).toBe('100ms')

    vi.advanceTimersByTime(200)
    mocks.current.mockReturnValue(observation({ x: 50, y: 60 }))
    feedback.show('B')

    expect(document.body.querySelectorAll('div')).toHaveLength(1)
    expect(element.textContent).toBe('B')
    expect(element.style.color).toBe('')
    expect(element.style.transform).toBe('translate3d(62px, 72px, 0)')
    expect(element.style.fontSize).toBe('12px')
    expect(element.style.transitionDuration).toBe('200ms')
    expect(rendererMocks.toModelPosition).toHaveBeenLastCalledWith({ x: 50, y: 60 })
    expect(rendererMocks.toRenderedPosition).toHaveBeenLastCalledWith({ x: 50, y: 60 })

    vi.advanceTimersByTime(799)
    expect(element.style.opacity).toBe('1')
    vi.advanceTimersByTime(1)
    expect(element.style.opacity).toBe('0')
    vi.advanceTimersByTime(200)
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
})

test('无观测：presentCanvasFeedback 不显示、不创建 DOM / 计时器 / 订阅', () => {
    presentCanvasFeedback('X')

    expect(mocks.current).toHaveBeenCalledTimes(1)
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(rendererMocks.toModelPosition).not.toHaveBeenCalled()
    expect(rendererMocks.onViewportChange).not.toHaveBeenCalled()
    expect(mocks.subscribe).not.toHaveBeenCalled()
})

test('指针在画布外：presentCanvasFeedback 不显示、不创建 DOM / 计时器 / 订阅', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }, false))

    presentCanvasFeedback('X')

    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(rendererMocks.toModelPosition).not.toHaveBeenCalled()
    expect(rendererMocks.onViewportChange).not.toHaveBeenCalled()
    expect(mocks.subscribe).not.toHaveBeenCalled()
})

test('presentCanvasFeedback 有效时显示并在淡出清空后自动销毁', () => {
    mocks.current.mockReturnValue(observation({ x: 10, y: 20 }))

    presentCanvasFeedback('X')

    const element = document.body.querySelector('div')!
    expect(element.textContent).toBe('X')
    expect(element.style.transform).toBe('translate3d(22px, 32px, 0)')

    vi.advanceTimersByTime(1000)
    expect(document.body.querySelectorAll('div')).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(rendererMocks.viewportUnsubscribes[0]).toHaveBeenCalledTimes(1)
})
