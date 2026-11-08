/**
 * 画布级全局绑定表（`createGlobalBindingsOfCanvas`）的单元测试。
 *
 * @remarks
 * 输入状态、反馈呈现、渲染层、中介者与图操作用例以假实现替换，
 * 用于分辨锚点来源、悬停声明、反馈文本与键盘 / 右键的落点。
 */

import { createGlobalBindingsOfCanvas } from './global_bindings_of_canvas'

import type { InputEvent, Point } from '@/input/types'
import type { Viewport } from './capabilities/viewport'

const {
    fakePointerState,
    fakeShowFlash,
    fakeSetOwnerClasses,
    fakeOnRightClick,
    fakeOnClearSelection,
    fakeOnConfirmSelection,
    fakeUndo,
    fakeRedo,
} = vi.hoisted(() => ({
    fakePointerState: vi.fn(),
    fakeShowFlash: vi.fn(),
    fakeSetOwnerClasses: vi.fn(),
    fakeOnRightClick: vi.fn(),
    fakeOnClearSelection: vi.fn(),
    fakeOnConfirmSelection: vi.fn(),
    fakeUndo: vi.fn(),
    fakeRedo: vi.fn(),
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

beforeEach(() => {
    fakePointerState.mockReset()
    fakeShowFlash.mockReset()
    fakeSetOwnerClasses.mockReset()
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

test('产出十三条绑定：悬停三条、相机四条、右键一条、键盘五条，按此顺序', () => {
    const { viewport } = fakeViewport()

    const bindings = createGlobalBindingsOfCanvas({ viewport })

    expect(bindings.map((binding) => binding.when.form)).toEqual([
        'hover',
        'hover',
        'hover',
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
    // 悬停按命中分三行：进入节点、离开到边、离开到空白
    expect(bindings.slice(0, 3).map((binding) => ('hit' in binding.when ? binding.when.hit : undefined))).toEqual([
        'node',
        'edge',
        'none',
    ])
    // 相机四条不看修饰键：与旧的手势实现等价
    expect(bindings.slice(3, 7).map((binding) => binding.when.modifiers)).toEqual(['*', '*', '*', '*'])
    expect(bindings[7]?.when).toMatchObject({ device: 'pointer', key: 'right', form: 'click', modifiers: '*' })
    expect(bindings.slice(8).map((binding) => ('key' in binding.when ? binding.when.key : undefined))).toEqual([
        'escape',
        'space',
        'enter',
        'z',
        'y',
    ])
    // Esc / Space / Enter 不看修饰键；撤销 / 重做精确匹配 ctrl
    expect(bindings.slice(8).map((binding) => binding.when.modifiers)).toEqual(['*', '*', '*', 'ctrl', 'ctrl'])
})

test('中键按下：以输入状态的指针位置开始平移会话', () => {
    const { viewport, beginPan } = fakeViewport()
    fakePointerState.mockReturnValue({ position: { x: 12, y: 34 }, hit: 'none' })
    const [, , , middlePress] = createGlobalBindingsOfCanvas({ viewport })

    middlePress?.run({ device: 'pointer', key: 'middle', form: 'press', hit: 'none', modifiers: '' })

    expect(beginPan).toHaveBeenCalledWith({ x: 12, y: 34 })
})

test('中键松开与中止：都结束平移会话', () => {
    const { viewport, endPan } = fakeViewport()
    const [, , , , middleRelease, middleAbort] = createGlobalBindingsOfCanvas({ viewport })

    middleRelease?.run({ device: 'pointer', key: 'middle', form: 'release', hit: 'none', modifiers: '' })
    middleAbort?.run({ device: 'pointer', key: 'middle', form: 'abort', hit: 'none', modifiers: '' })

    expect(endPan).toHaveBeenCalledTimes(2)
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
    const [, , , , , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    wheel?.run({ device: 'pointer', form: 'wheel', hit: 'none', modifiers: '', delta: -120 })

    expect(zoomByDelta).toHaveBeenCalledTimes(1)
    expect(zoomByDelta).toHaveBeenCalledWith(-120, { x: 42, y: 17 })
})

test('滚轮绑定：锚点取自输入状态，事件上另带的位置字段被忽略', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    fakePointerState.mockReturnValue({ position: { x: 7, y: 9 }, hit: 'edge', targetId: 'edge-ab' })
    const [, , , , , , wheel] = createGlobalBindingsOfCanvas({ viewport })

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
    const [, , , , , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    setZoom(1.234)
    wheel?.ui?.flash?.()

    expect(fakeShowFlash).toHaveBeenCalledTimes(1)
    expect(fakeShowFlash.mock.calls[0]?.[0]).toBe('123%')
})

test('右键单击：节点上的单击也退出工具，一次单击只退出一次', () => {
    const { viewport } = fakeViewport()
    const [, , , , , , , rightClick] = createGlobalBindingsOfCanvas({ viewport })

    rightClick?.run({ device: 'pointer', key: 'right', form: 'click', hit: 'node', modifiers: 'shift' })

    expect(fakeOnRightClick).toHaveBeenCalledTimes(1)
})

test('Esc 清空选中，Space 与 Enter 各确认一次，均不看修饰键', () => {
    const { viewport } = fakeViewport()
    const [, , , , , , , , escape, space, enter] = createGlobalBindingsOfCanvas({ viewport })

    escape?.run({ device: 'key', key: 'escape', form: 'press', hit: 'none', modifiers: 'shift' })
    space?.run({ device: 'key', key: 'space', form: 'press', hit: 'none', modifiers: 'ctrl+shift' })
    enter?.run({ device: 'key', key: 'enter', form: 'press', hit: 'none', modifiers: '' })

    expect(fakeOnClearSelection).toHaveBeenCalledTimes(1)
    expect(fakeOnConfirmSelection).toHaveBeenCalledTimes(2)
})

test('Ctrl+Z 撤销、Ctrl+Y 重做：各触发一次', async () => {
    const { viewport } = fakeViewport()
    const [, , , , , , , , , , , undoBinding, redoBinding] = createGlobalBindingsOfCanvas({ viewport })

    await undoBinding?.run({ device: 'key', key: 'z', form: 'press', hit: 'none', modifiers: 'ctrl' })
    await redoBinding?.run({ device: 'key', key: 'y', form: 'press', hit: 'none', modifiers: 'ctrl' })

    expect(fakeUndo).toHaveBeenCalledTimes(1)
    expect(fakeRedo).toHaveBeenCalledTimes(1)
})
