/**
 * 相机能力（`createViewport`）的单元测试：零滚动短路、平移增量与会话边界、当前级别转出、
 * 端点冻结与往返可逆。
 *
 * @remarks
 * 渲染层以假原语替换，只验证能力自己算出的数值；缩放倍率不在此断言，避免把灵敏度常量写进测试。
 */

import { createViewport } from './viewport'

import type { Point } from '@/input/types'
import type { ViewportPrimitives } from './viewport'

const ANCHOR: Point = { x: 0, y: 0 }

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

/** 带真实截断行为的假相机：`zoomTo` 会按范围收窄后再写回，供端点相关用例使用。 */
function fakeCamera(
    initial = 1,
    limits = { min: 0.5, max: 2 },
): {
    primitives: ViewportPrimitives
    zoomTo: ReturnType<typeof vi.fn<(level: number, anchor: Point) => void>>
    current: () => number
    reset: (level: number) => void
} {
    let zoom = initial
    const zoomTo = vi.fn<(level: number, anchor: Point) => void>((level) => {
        zoom = Math.min(limits.max, Math.max(limits.min, level))
    })

    return {
        primitives: { getZoom: () => zoom, getZoomLimits: () => limits, panBy: vi.fn(), zoomTo },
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

test('zoomByDelta(0)：不调用缩放原语', () => {
    const { primitives, zoomTo } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.zoomByDelta(0, { x: 10, y: 10 })

    expect(zoomTo).not.toHaveBeenCalled()
})

test('followPan 连续两次：第二次传给平移原语的是两次位置的差值', () => {
    const { primitives, panBy } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.beginPan({ x: 10, y: 10 })
    viewport.followPan({ x: 25, y: 4 })
    viewport.followPan({ x: 30, y: 40 })

    expect(panBy).toHaveBeenNthCalledWith(1, { x: 15, y: -6 })
    expect(panBy).toHaveBeenNthCalledWith(2, { x: 5, y: 36 })
})

test('followPan 没有进行中的会话时忽略', () => {
    const { primitives, panBy } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.followPan({ x: 5, y: 5 })

    expect(panBy).not.toHaveBeenCalled()
})

test('endPan 之后 followPan 不再调用平移原语', () => {
    const { primitives, panBy } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.beginPan({ x: 0, y: 0 })
    viewport.followPan({ x: 10, y: 0 })
    viewport.endPan()
    viewport.followPan({ x: 20, y: 0 })

    expect(panBy).toHaveBeenCalledTimes(1)
})

test('到达上限后继续向上滚：不再调用缩放原语', () => {
    const { primitives, zoomTo, current } = fakeCamera()
    const viewport = createViewport(primitives)

    for (let i = 0; i < 10; i++) viewport.zoomByDelta(-100, ANCHOR)

    expect(current()).toBe(2)
    const callsAtCap = zoomTo.mock.calls.length

    for (let i = 0; i < 5; i++) viewport.zoomByDelta(-100, ANCHOR)

    expect(zoomTo.mock.calls.length).toBe(callsAtCap)
})

test('到达下限后继续向下滚：不再调用缩放原语', () => {
    const { primitives, zoomTo, current } = fakeCamera()
    const viewport = createViewport(primitives)

    for (let i = 0; i < 10; i++) viewport.zoomByDelta(100, ANCHOR)

    expect(current()).toBe(0.5)
    const callsAtCap = zoomTo.mock.calls.length

    for (let i = 0; i < 5; i++) viewport.zoomByDelta(100, ANCHOR)

    expect(zoomTo.mock.calls.length).toBe(callsAtCap)
})

test('溢出后反向一格：真实级别回到越界前的值', () => {
    const { primitives, current } = fakeCamera()
    const viewport = createViewport(primitives)

    let lastBelowCap = current()
    for (let i = 0; i < 100 && current() < 2; i++) {
        lastBelowCap = current()
        viewport.zoomByDelta(-100, ANCHOR)
    }

    expect(current()).toBe(2)

    viewport.zoomByDelta(100, ANCHOR)

    expect(current()).toBeCloseTo(lastBelowCap, 10)
})

test('反向滚回原位后再向上：逐格值与原路径一致', () => {
    const { primitives, current } = fakeCamera()
    const viewport = createViewport(primitives)

    for (let i = 0; i < 10; i++) viewport.zoomByDelta(-100, ANCHOR)
    expect(current()).toBe(2)

    for (let i = 0; i < 5; i++) viewport.zoomByDelta(100, ANCHOR)

    expect(current()).toBeCloseTo(1, 6)
})

test('视口被外部复位后：虚拟级别跟随真实级别，不再冻结在端点', () => {
    const { primitives, current, reset } = fakeCamera()
    const viewport = createViewport(primitives)

    for (let i = 0; i < 10; i++) viewport.zoomByDelta(-100, ANCHOR)
    expect(current()).toBe(2)

    reset(1)
    viewport.zoomByDelta(-100, ANCHOR)

    expect(current()).toBeGreaterThan(1)
    expect(current()).toBeLessThan(2)
})
