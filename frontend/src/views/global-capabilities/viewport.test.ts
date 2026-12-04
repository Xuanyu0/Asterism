/**
 * 相机能力（`createViewport`）的单元测试：零滚动短路、平移增量与会话边界、当前级别转出。
 *
 * @remarks
 * 渲染层以假原语替换，只验证能力自己算出的数值；缩放倍率不在此断言，避免把灵敏度常量写进测试。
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
