/**
 * 画布级全局绑定表（`createGlobalBindingsOfCanvas`）的单元测试。
 *
 * @remarks
 * 输入状态、反馈呈现与渲染层以假实现替换，用于分辨锚点来源、悬停声明与反馈文本。
 */

import { createGlobalBindingsOfCanvas } from './global_bindings_of_canvas'

import type { InputEvent, Point } from '@/input/types'
import type { Viewport } from './capabilities/viewport'

const { fakePointerState, fakeShowFlash, fakeSetOwnerClasses } = vi.hoisted(() => ({
    fakePointerState: vi.fn(),
    fakeShowFlash: vi.fn(),
    fakeSetOwnerClasses: vi.fn(),
}))

vi.mock('@/input/input_state', () => ({
    useInputState: () => ({ pointerState: fakePointerState }),
}))

vi.mock('./ui-feedback/flash_feedback', () => ({
    showFlash: fakeShowFlash,
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ setOwnerClasses: fakeSetOwnerClasses }),
}))

beforeEach(() => {
    fakePointerState.mockReset()
    fakeShowFlash.mockReset()
    fakeSetOwnerClasses.mockReset()
})

function fakeViewport(initialZoom = 1): {
    viewport: Viewport
    zoomByDelta: ReturnType<typeof vi.fn<(delta: number, anchor: Point) => void>>
    setZoom: (level: number) => void
} {
    let zoom = initialZoom
    const zoomByDelta = vi.fn<(delta: number, anchor: Point) => void>()

    return {
        viewport: { getZoom: () => zoom, beginPan: vi.fn(), followPan: vi.fn(), endPan: vi.fn(), zoomByDelta },
        zoomByDelta,
        setZoom: (level) => {
            zoom = level
        },
    }
}

test('产出三条悬停与一条滚轮绑定', () => {
    const { viewport } = fakeViewport()

    const bindings = createGlobalBindingsOfCanvas({ viewport })

    // 悬停按命中分三行：进入节点、离开到边、离开到空白
    expect(bindings.map((binding) => binding.when.form)).toEqual(['hover', 'hover', 'hover', 'wheel'])
    expect(bindings.slice(0, 3).map((binding) => ('hit' in binding.when ? binding.when.hit : undefined))).toEqual([
        'node',
        'edge',
        'none',
    ])
})

test('悬停绑定：命中节点时声明 class，离开节点时清空', () => {
    const { viewport } = fakeViewport()
    const [onNode, onEdge, onNone] = createGlobalBindingsOfCanvas({ viewport })

    onNode?.run({ device: 'pointer', form: 'hover', hit: 'node', id: 'n1', modifiers: '' })
    expect(fakeSetOwnerClasses).toHaveBeenLastCalledWith('hover', ['n1'], 'label-focus')

    onEdge?.run({ device: 'pointer', form: 'hover', hit: 'edge', id: 'e1', modifiers: '' })
    expect(fakeSetOwnerClasses).toHaveBeenLastCalledWith('hover', [], 'label-focus')

    onNone?.run({ device: 'pointer', form: 'hover', hit: 'none', modifiers: '' })
    expect(fakeSetOwnerClasses).toHaveBeenLastCalledWith('hover', [], 'label-focus')
})

test('滚轮绑定：滚动量原样交给相机能力', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    fakePointerState.mockReturnValue({ position: { x: 42, y: 17 }, hit: 'none' })
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    wheel?.run({ device: 'pointer', form: 'wheel', hit: 'none', modifiers: '', delta: -120 })

    expect(zoomByDelta).toHaveBeenCalledTimes(1)
    expect(zoomByDelta).toHaveBeenCalledWith(-120, { x: 42, y: 17 })
})

test('滚轮绑定：锚点取自输入状态，事件上另带的位置字段被忽略', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    fakePointerState.mockReturnValue({ position: { x: 7, y: 9 }, hit: 'edge', targetId: 'edge-ab' })
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    const eventWithPosition = {
        device: 'pointer',
        form: 'wheel',
        hit: 'none',
        modifiers: '',
        delta: 100,
        position: { x: 500, y: 500 },
    } as unknown as InputEvent

    wheel?.run(eventWithPosition)

    expect(zoomByDelta).toHaveBeenCalledWith(100, { x: 7, y: 9 })
})

test('滚轮绑定：反馈是命令式，文本为缩放完成后的整数百分比', () => {
    const { viewport, setZoom } = fakeViewport(1)
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    setZoom(1.234)
    wheel?.ui?.flash?.()

    expect(fakeShowFlash).toHaveBeenCalledTimes(1)
    expect(fakeShowFlash.mock.calls[0]?.[0]).toBe('123%')
})
