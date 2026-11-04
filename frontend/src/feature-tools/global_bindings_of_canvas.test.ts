/**
 * 画布级全局绑定表（`createGlobalBindingsOfCanvas`）的单元测试。
 *
 * @remarks
 * 输入状态以假实现替换，用于分辨锚点究竟取自输入状态还是事件载荷。
 */

import { createGlobalBindingsOfCanvas } from './global_bindings_of_canvas'

import type { InputEvent, Point } from '@/input/types'
import type { Viewport } from './capabilities/viewport'

const { fakePointerState } = vi.hoisted(() => ({ fakePointerState: vi.fn() }))

vi.mock('@/input/input_state', () => ({
    useInputState: () => ({ pointerState: fakePointerState }),
}))

function fakeViewport(): {
    viewport: Viewport
    zoomByDelta: ReturnType<typeof vi.fn<(delta: number, anchor: Point) => void>>
} {
    const zoomByDelta = vi.fn<(delta: number, anchor: Point) => void>()

    return {
        viewport: { beginPan: vi.fn(), followPan: vi.fn(), endPan: vi.fn(), zoomByDelta },
        zoomByDelta,
    }
}

test('只产出一条滚轮绑定，修饰键与命中取通配缺省', () => {
    const { viewport } = fakeViewport()

    const bindings = createGlobalBindingsOfCanvas({ viewport })

    expect(bindings).toHaveLength(1)
    expect(bindings[0]?.when).toEqual({ device: 'pointer', form: 'wheel', hit: '*', modifiers: '*' })
})

test('滚动量原样交给相机能力', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    fakePointerState.mockReturnValue({ position: { x: 42, y: 17 }, hit: 'none' })
    const [binding] = createGlobalBindingsOfCanvas({ viewport })

    binding?.run({ device: 'pointer', form: 'wheel', hit: 'none', modifiers: '', delta: -120 })

    expect(zoomByDelta).toHaveBeenCalledTimes(1)
    expect(zoomByDelta).toHaveBeenCalledWith(-120, { x: 42, y: 17 })
})

test('锚点取自输入状态：事件上另带的位置字段被忽略', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    fakePointerState.mockReturnValue({ position: { x: 7, y: 9 }, hit: 'edge', targetId: 'edge-ab' })
    const [binding] = createGlobalBindingsOfCanvas({ viewport })

    // 真实滚轮事件不携带位置；这里刻意多塞一个，验证绑定不读它
    const eventWithPosition = {
        device: 'pointer',
        form: 'wheel',
        hit: 'none',
        modifiers: '',
        delta: 100,
        position: { x: 500, y: 500 },
    } as unknown as InputEvent

    binding?.run(eventWithPosition)

    expect(zoomByDelta).toHaveBeenCalledWith(100, { x: 7, y: 9 })
})
