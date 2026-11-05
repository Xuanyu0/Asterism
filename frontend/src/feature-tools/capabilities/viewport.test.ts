/**
 * 相机能力（`createViewport`）的单元测试：滚轮倍率与锚点、零滚动短路、平移增量与会话边界、
 * 当前级别转出。
 *
 * @remarks
 * 渲染层以假原语替换，只验证能力自己算出的数值。
 */

import { createViewport } from './viewport'

import type { Point } from '@/input/types'
import type { ViewportPrimitives } from './viewport'

function fakePrimitives(zoom = 1): {
    primitives: ViewportPrimitives
    panBy: ReturnType<typeof vi.fn<(delta: Point) => void>>
    zoomTo: ReturnType<typeof vi.fn<(level: number, anchor: Point) => void>>
} {
    const panBy = vi.fn<(delta: Point) => void>()
    const zoomTo = vi.fn<(level: number, anchor: Point) => void>()

    return { primitives: { getZoom: () => zoom, panBy, zoomTo }, panBy, zoomTo }
}

test('getZoom：转出注入原语的当前级别', () => {
    const { primitives } = fakePrimitives(1.75)

    expect(createViewport(primitives).getZoom()).toBe(1.75)
})

test('zoomByDelta(100)：放大到原级别 × exp(-0.03)，锚点原样透传', () => {
    const { primitives, zoomTo } = fakePrimitives()
    const viewport = createViewport(primitives)
    const anchor = { x: 120, y: 80 }

    viewport.zoomByDelta(100, anchor)

    expect(zoomTo).toHaveBeenCalledTimes(1)
    expect(zoomTo.mock.calls[0]?.[0]).toBeCloseTo(Math.exp(-0.03), 12)
    expect(zoomTo.mock.calls[0]?.[1]).toEqual(anchor)
})

test('zoomByDelta(-100)：缩小到原级别 × exp(0.03)', () => {
    const { primitives, zoomTo } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.zoomByDelta(-100, { x: 0, y: 0 })

    expect(zoomTo.mock.calls[0]?.[0]).toBeCloseTo(Math.exp(0.03), 12)
})

test('zoomByDelta 基于当前级别计算，不假设为 1', () => {
    const { primitives, zoomTo } = fakePrimitives(2)
    const viewport = createViewport(primitives)

    viewport.zoomByDelta(100, { x: 0, y: 0 })

    expect(zoomTo.mock.calls[0]?.[0]).toBeCloseTo(2 * Math.exp(-0.03), 12)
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
