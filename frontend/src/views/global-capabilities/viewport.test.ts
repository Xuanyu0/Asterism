/**
 * 相机能力（`createViewport`）的单元测试：零滚动短路、平移增量与会话边界、当前级别转出、
 * 端点冻结、往返可逆与缓动逐帧逼近。
 *
 * @remarks
 * 渲染层以假原语替换，全局 requestAnimationFrame 以收集回调的桩替换，帧由测试手动 pump；
 * 缩放倍率不在此断言，避免把灵敏度常量写进测试。
 */

import { createViewport } from './viewport'

import type { Point } from '@/input/types'
import type { Viewport, ViewportPrimitives } from './viewport'

const ANCHOR: Point = { x: 0, y: 0 }

/** 待执行的帧回调；由桩收集。 */
let frames: Array<(now: number) => void> = []

beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        frames.push(callback)
        return frames.length
    })
})

afterEach(() => {
    vi.unstubAllGlobals()
})

/** 执行队列里的下一帧。 */
function pumpFrame(now: number): void {
    frames.shift()?.(now)
}

/** 是否还有待执行的帧。 */
function pendingFrame(): boolean {
    return frames.length > 0
}

/** 反复推进缓动直到帧队列清空；超过上限视为不收敛。 */
function settle(): void {
    for (let count = 0, now = 0; pendingFrame(); count++, now += 16) {
        if (count >= 1000) throw new Error('缓动未在 1000 帧内收敛')

        pumpFrame(now)
    }
}

function fakePrimitives(zoom = 1): {
    primitives: ViewportPrimitives
    panBy: ReturnType<typeof vi.fn<(delta: Point) => void>>
    zoomTo: ReturnType<typeof vi.fn<(level: number, anchor: Point) => void>>
} {
    const panBy = vi.fn<(delta: Point) => void>()
    const zoomTo = vi.fn<(level: number, anchor: Point) => void>()

    return {
        primitives: { getZoom: () => zoom, getZoomLimits: () => ({ min: 0.5, max: 2 }), panBy, zoomTo },
        panBy,
        zoomTo,
    }
}

/** 带真实截断行为的假相机：`zoomTo` 按范围收窄后再写回。 */
function fakeCamera(
    initial = 1,
    limits = { min: 0.5, max: 2 },
): {
    viewport: Viewport
    zoomTo: ReturnType<typeof vi.fn<(level: number, anchor: Point) => void>>
    current: () => number
    reset: (level: number) => void
} {
    let zoom = initial
    const zoomTo = vi.fn<(level: number, anchor: Point) => void>((level) => {
        zoom = Math.min(limits.max, Math.max(limits.min, level))
    })

    const viewport = createViewport({
        getZoom: () => zoom,
        getZoomLimits: () => limits,
        panBy: vi.fn(),
        zoomTo,
    })

    return {
        viewport,
        zoomTo,
        current: () => zoom,
        reset: (level) => {
            zoom = level
        },
    }
}

test('getZoom：转出注入原语的当前级别', () => {
    const { primitives } = fakePrimitives(1.75)

    expect(createViewport(primitives).getZoom()).toBe(1.75)
})

test('isPanning：跟随 beginPan / endPan 的会话边界', () => {
    const { primitives } = fakePrimitives()
    const viewport = createViewport(primitives)

    expect(viewport.isPanning()).toBe(false)

    viewport.beginPan({ x: 0, y: 0 })
    expect(viewport.isPanning()).toBe(true)

    viewport.endPan()
    expect(viewport.isPanning()).toBe(false)
})

test('zoomByDelta(0)：不产生缓动', () => {
    const camera = fakeCamera()

    camera.viewport.zoomByDelta(0, ANCHOR)

    expect(pendingFrame()).toBe(false)
})

test('没有待处理目标时不会排帧', () => {
    fakeCamera()

    expect(pendingFrame()).toBe(false)
})

test('滚轮后显示级别不立即跳变，逐帧单调逼近目标', () => {
    const camera = fakeCamera()

    camera.viewport.zoomByDelta(-100, ANCHOR)
    expect(camera.current()).toBe(1)
    expect(pendingFrame()).toBe(true)

    pumpFrame(0)
    const first = camera.current()
    expect(first).toBeGreaterThan(1)

    pumpFrame(16)
    const second = camera.current()
    expect(second).toBeGreaterThan(first)

    settle()
    expect(camera.current()).toBeGreaterThan(second)
    expect(camera.current()).toBeLessThan(1.2)
})

test('缓动期间继续滚动：目标累乘，显示追赶新的目标', () => {
    const single = fakeCamera()
    single.viewport.zoomByDelta(-100, ANCHOR)
    settle()

    const camera = fakeCamera()
    camera.viewport.zoomByDelta(-100, ANCHOR)
    pumpFrame(0)
    camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()

    expect(camera.current()).toBeGreaterThan(single.current())
})

test('到达上限后继续向上滚：显示级别停在端点', () => {
    const camera = fakeCamera()

    for (let i = 0; i < 10; i++) camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()

    expect(camera.current()).toBe(2)

    for (let i = 0; i < 5; i++) camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()

    expect(camera.current()).toBe(2)
})

test('到达下限后继续向下滚：显示级别停在端点', () => {
    const camera = fakeCamera()

    for (let i = 0; i < 10; i++) camera.viewport.zoomByDelta(100, ANCHOR)
    settle()

    expect(camera.current()).toBe(0.5)

    for (let i = 0; i < 5; i++) camera.viewport.zoomByDelta(100, ANCHOR)
    settle()

    expect(camera.current()).toBe(0.5)
})

test('溢出后反向一格：显示级别回到越界前的值', () => {
    const camera = fakeCamera()

    let lastBelowCap = camera.current()
    for (let i = 0; i < 100 && camera.current() < 2; i++) {
        lastBelowCap = camera.current()
        camera.viewport.zoomByDelta(-100, ANCHOR)
        settle()
    }

    expect(camera.current()).toBe(2)

    camera.viewport.zoomByDelta(100, ANCHOR)
    settle()

    expect(camera.current()).toBeCloseTo(lastBelowCap, 10)
})

test('反向滚回原位：显示级别回到 100%', () => {
    const camera = fakeCamera()

    for (let i = 0; i < 10; i++) camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()
    expect(camera.current()).toBe(2)

    for (let i = 0; i < 5; i++) camera.viewport.zoomByDelta(100, ANCHOR)
    settle()

    expect(camera.current()).toBeCloseTo(1, 6)
})

test('视口被外部复位后：虚拟级别跟随真实级别，不再冻结在端点', () => {
    const camera = fakeCamera()

    for (let i = 0; i < 10; i++) camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()
    expect(camera.current()).toBe(2)

    camera.reset(1)
    camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()

    expect(camera.current()).toBeGreaterThan(1)
    expect(camera.current()).toBeLessThan(2)
})

test('zoomByDelta 返回钳制后的目标缩放：放大、缩回到端点', () => {
    const camera = fakeCamera()

    const enlarged = camera.viewport.zoomByDelta(-100, ANCHOR)
    expect(enlarged).toBeGreaterThan(1)
    expect(enlarged).toBeLessThan(2)
    // 返回目标级别，而当前显示级别仍在缓动起点
    expect(camera.current()).toBe(1)

    for (let i = 0; i < 100; i++) camera.viewport.zoomByDelta(-100, ANCHOR)
    settle()
    expect(camera.current()).toBe(2)
    expect(camera.viewport.zoomByDelta(-100, ANCHOR)).toBe(2)
    expect(camera.viewport.getTargetZoom()).toBe(2)

    const reduced = camera.viewport.zoomByDelta(100, ANCHOR)
    expect(reduced).toBeLessThan(2)
    expect(reduced).toBeGreaterThan(0.5)

    for (let i = 0; i < 100; i++) camera.viewport.zoomByDelta(100, ANCHOR)
    settle()
    expect(camera.current()).toBe(0.5)
    expect(camera.viewport.zoomByDelta(100, ANCHOR)).toBe(0.5)
    expect(camera.viewport.getTargetZoom()).toBe(0.5)
})

test('zoomByDelta(0) 返回当前目标缩放，不排帧', () => {
    const camera = fakeCamera()

    const target = camera.viewport.zoomByDelta(-100, ANCHOR)
    expect(camera.viewport.zoomByDelta(0, ANCHOR)).toBe(target)
    expect(camera.viewport.getTargetZoom()).toBe(target)
})
