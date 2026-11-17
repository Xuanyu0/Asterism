/**
 * 画布级全局绑定表（`createGlobalBindingsOfCanvas`）的单元测试。
 *
 * @remarks
 * 反馈呈现、中介者与图操作用例以假实现替换；命中与位置直接构造观测传给命令，
 * 不再铺垫输入状态 mock。用于分辨相机锚点来源、反馈文本与键盘 / 右键的落点。悬停三行已下沉到默认工具，本表不再有悬停。
 */

import { createGlobalBindingsOfCanvas } from './global_bindings_of_canvas'

import type { PointerRuntimeData, Point, EventRuntimeData } from '@/input/types'
import type { Viewport } from '@/views/global-capabilities/viewport'

const { fakeShowFlash, fakeOnRightClick, fakeOnClearSelection, fakeOnConfirmSelection, fakeUndo, fakeRedo } =
    vi.hoisted(() => ({
        fakeShowFlash: vi.fn(),
        fakeOnRightClick: vi.fn(),
        fakeOnClearSelection: vi.fn(),
        fakeOnConfirmSelection: vi.fn(),
        fakeUndo: vi.fn(),
        fakeRedo: vi.fn(),
    }))

vi.mock('./ui-feedback/flash_feedback', () => ({
    showFlash: fakeShowFlash,
}))

vi.mock('@/feature-tools/mediator', () => ({
    useToolMediator: () => ({
        onRightClick: fakeOnRightClick,
        onClearSelection: fakeOnClearSelection,
        onConfirmSelection: fakeOnConfirmSelection,
    }),
}))

vi.mock('@/graph/use-case/useGraphOperation', () => ({
    useGraphOperation: () => ({ undo: fakeUndo, redo: fakeRedo }),
}))

/** 由观测字段覆盖项构造运行期观测；缺省为未识别命中、零滚动、原点。 */
function observe(overrides: Partial<PointerRuntimeData> = {}): EventRuntimeData {
    return {
        pointer: {
            renderedPosition: { x: 0, y: 0 },
            modelPosition: { x: 0, y: 0 },
            hit: { kind: 'unknown' },
            delta: 0,
            ...overrides,
        },
        key: { key: '', modifiers: '' },
    }
}

beforeEach(() => {
    fakeShowFlash.mockReset()
    fakeOnRightClick.mockReset()
    fakeOnClearSelection.mockReset()
    fakeOnConfirmSelection.mockReset()
    fakeUndo.mockReset()
    fakeRedo.mockReset()
})

function fakeViewport(initialZoom = 1): {
    viewport: Viewport
    zoomByDelta: ReturnType<typeof vi.fn<(delta: number, anchor: Point) => void>>
    beginPan: ReturnType<typeof vi.fn<(position: Point) => void>>
    endPan: ReturnType<typeof vi.fn<() => void>>
    setZoom: (level: number) => void
} {
    let zoom = initialZoom
    const zoomByDelta = vi.fn<(delta: number, anchor: Point) => void>()
    const beginPan = vi.fn<(position: Point) => void>()
    const endPan = vi.fn<() => void>()

    return {
        viewport: { getZoom: () => zoom, beginPan, followPan: vi.fn(), endPan, zoomByDelta },
        zoomByDelta,
        beginPan,
        endPan,
        setZoom: (level) => {
            zoom = level
        },
    }
}

test('产出十条绑定：相机三条、缩放一条、右键一条、键盘五条，按此顺序', () => {
    const { viewport } = fakeViewport()

    const bindings = createGlobalBindingsOfCanvas({ viewport })

    expect(bindings.map((binding) => binding.when.form)).toEqual([
        'press',
        'release',
        'abort',
        'wheel',
        'click',
        'press',
        'press',
        'press',
        'press',
        'press',
    ])
    // 悬停三行已下沉到默认工具，本表不再有悬停
    expect(bindings.every((binding) => binding.when.form !== 'hover')).toBe(true)
    // 相机四条不看修饰键：与旧的手势实现等价
    expect(bindings.slice(0, 4).map((binding) => binding.when.modifiers)).toEqual(['*', '*', '*', '*'])
    expect(bindings[4]?.when).toMatchObject({ device: 'pointer', key: 'right', form: 'click', modifiers: '*' })
    expect(bindings.slice(5).map((binding) => ('key' in binding.when ? binding.when.key : undefined))).toEqual([
        'escape',
        'space',
        'enter',
        'z',
        'y',
    ])
    // Esc / Space / Enter 不看修饰键；撤销 / 重做精确匹配 ctrl
    expect(bindings.slice(5).map((binding) => binding.when.modifiers)).toEqual(['*', '*', '*', 'ctrl', 'ctrl'])
})

test('中键按下：以观测的渲染坐标开始平移会话', () => {
    const { viewport, beginPan } = fakeViewport()
    const [middlePress] = createGlobalBindingsOfCanvas({ viewport })

    middlePress?.run(observe({ renderedPosition: { x: 12, y: 34 } }))

    expect(beginPan).toHaveBeenCalledWith({ x: 12, y: 34 })
})

test('中键松开与中止：都结束平移会话', () => {
    const { viewport, endPan } = fakeViewport()
    const [, middleRelease, middleAbort] = createGlobalBindingsOfCanvas({ viewport })

    middleRelease?.run(observe())
    middleAbort?.run(observe())

    expect(endPan).toHaveBeenCalledTimes(2)
})

test('滚轮绑定：滚动量原样交给相机能力', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    wheel?.run(observe({ renderedPosition: { x: 42, y: 17 }, delta: -120 }))

    expect(zoomByDelta).toHaveBeenCalledTimes(1)
    expect(zoomByDelta).toHaveBeenCalledWith(-120, { x: 42, y: 17 })
})

test('滚轮绑定：锚点取自观测的渲染坐标，模型坐标不参与', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    wheel?.run(observe({ renderedPosition: { x: 7, y: 9 }, modelPosition: { x: 500, y: 500 }, delta: 100 }))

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

test('右键单击：节点上的单击也退出工具，一次单击只退出一次', () => {
    const { viewport } = fakeViewport()
    const [, , , , rightClick] = createGlobalBindingsOfCanvas({ viewport })

    rightClick?.run(observe({ hit: { kind: 'node', id: 'n1' } }))

    expect(fakeOnRightClick).toHaveBeenCalledTimes(1)
})

test('Esc 清空选中，Space 与 Enter 各确认一次，均不看修饰键', () => {
    const { viewport } = fakeViewport()
    const [, , , , , escape, space, enter] = createGlobalBindingsOfCanvas({ viewport })

    escape?.run(observe())
    space?.run(observe())
    enter?.run(observe())

    expect(fakeOnClearSelection).toHaveBeenCalledTimes(1)
    expect(fakeOnConfirmSelection).toHaveBeenCalledTimes(2)
})

test('Ctrl+Z 撤销、Ctrl+Y 重做：各触发一次', async () => {
    const { viewport } = fakeViewport()
    const [, , , , , , , , undoBinding, redoBinding] = createGlobalBindingsOfCanvas({ viewport })

    await undoBinding?.run(observe())
    await redoBinding?.run(observe())

    expect(fakeUndo).toHaveBeenCalledTimes(1)
    expect(fakeRedo).toHaveBeenCalledTimes(1)
})
