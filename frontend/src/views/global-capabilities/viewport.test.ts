/**
 * 相机能力（`createViewport`）的单元测试：零滚动短路、平移累积与帧节流、会话边界、当前级别转出。
 *
 * @remarks
 * 渲染层以假原语替换，只验证能力自己算出的数值；缩放倍率不在此断言，避免把灵敏度常量写进测试。
 * 平移位移累积在浏览器帧回调里按 `PAN_FRAME_SKIP` 应用，测试手动接管帧队列逐帧推进。
 */

import { createViewport } from './viewport'

import type { Point } from '@/input/types'
import type { ViewportPrimitives } from './viewport'

/** 待执行的帧回调；测试自己推进一步。 */
let frames: FrameRequestCallback[] = []

beforeEach(() => {
    frames = []
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.push(callback)
        return frames.length
    })
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {
        frames = []
    })
})

/** 推进一个浏览器帧。 */
function stepFrame(): void {
    frames.shift()?.(0)
}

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

test('followPan 累积位移：到达帧倍数才应用一次', () => {
    const { primitives, panBy } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.beginPan({ x: 10, y: 10 })
    viewport.followPan({ x: 25, y: 4 })
    viewport.followPan({ x: 30, y: 40 })

    expect(panBy).not.toHaveBeenCalled()

    stepFrame()
    expect(panBy).not.toHaveBeenCalled()

    stepFrame()
    expect(panBy).toHaveBeenCalledTimes(1)
    expect(panBy).toHaveBeenCalledWith({ x: 20, y: 30 })
})

test('followPan 没有进行中的会话时忽略，也不排帧', () => {
    const { primitives, panBy } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.followPan({ x: 5, y: 5 })

    expect(panBy).not.toHaveBeenCalled()
    expect(frames).toHaveLength(0)
})

test('endPan：补上尚未应用的累积位移并取消已排队的帧', () => {
    const { primitives, panBy } = fakePrimitives()
    const viewport = createViewport(primitives)

    viewport.beginPan({ x: 0, y: 0 })
    viewport.followPan({ x: 10, y: 0 })
    viewport.followPan({ x: 20, y: 5 })
    expect(frames).toHaveLength(1)

    viewport.endPan()

    expect(panBy).toHaveBeenCalledTimes(1)
    expect(panBy).toHaveBeenCalledWith({ x: 20, y: 5 })
    expect(frames).toHaveLength(0)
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
