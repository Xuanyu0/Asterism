/**
 * 画布级全局绑定表（`createGlobalBindingsOfCanvas`）的单元测试。
 *
 * @remarks
 * 中介者与图操作用例以假实现替换；命中与位置直接构造观测传给命令，
 * 不再铺垫输入状态 mock。用于分辨相机锚点来源、反馈文本与键盘 / 右键的落点。悬停三行已下沉到默认工具，本表不再有悬停。
 */

import { createGlobalBindingsOfCanvas } from './global_bindings_of_canvas'

import type { Point, EventRuntimeData } from '@/input/types'
import type { Viewport } from '@/views/global-capabilities/viewport'

const { fakeUndo, fakeRedo, fakeActiveToolId, fakeActivate, fakeDeactivate, fakePresentPointerFeedback } = vi.hoisted(
    () => ({
        fakeOnRightClick: vi.fn(),
        fakeUndo: vi.fn(),
        fakeRedo: vi.fn(),
        fakeActiveToolId: { value: 'default' },
        fakeActivate: vi.fn(),
        fakeDeactivate: vi.fn(),
        fakePresentPointerFeedback: vi.fn(),
    }),
)

vi.mock('@/feature-tools/mediator', () => ({
    useToolMediator: () => ({
        activeToolId: fakeActiveToolId,
        activate: fakeActivate,
        deactivate: fakeDeactivate,
    }),
}))

vi.mock('@/graph/use-case/useGraphOperation', () => ({
    useGraphOperation: () => ({ undo: fakeUndo, redo: fakeRedo }),
}))

vi.mock('./ui/binding-ui/feedback/pointer_feedback', () => ({
    presentPointerFeedback: fakePresentPointerFeedback,
}))

/** 由观测字段覆盖项构造运行期观测；缺省为未识别命中、零滚动、原点。 */
function observe(overrides: Partial<EventRuntimeData['pointer']> = {}): EventRuntimeData {
    return {
        pointer: {
            renderedPosition: { x: 0, y: 0 },
            modelPosition: { x: 0, y: 0 },
            hit: { kind: 'unknown' },
            wheelDelta: 0,
            ...overrides,
        },
        key: { key: '', modifiers: '' },
    }
}

beforeEach(() => {
    fakeUndo.mockReset()
    fakeRedo.mockReset()
    fakeActiveToolId.value = 'default'
    fakeActivate.mockReset()
    fakeDeactivate.mockReset()
    fakePresentPointerFeedback.mockReset()
})

function fakeViewport(initialZoom = 1): {
    viewport: Viewport
    zoomByDelta: ReturnType<typeof vi.fn<(delta: number, anchor: Point) => number>>
    beginPan: ReturnType<typeof vi.fn<(position: Point) => void>>
    endPan: ReturnType<typeof vi.fn<() => void>>
    setZoom: (level: number) => void
} {
    let zoom = initialZoom
    const zoomByDelta = vi.fn<(delta: number, anchor: Point) => number>()
    const beginPan = vi.fn<(position: Point) => void>()
    const endPan = vi.fn<() => void>()

    return {
        viewport: {
            getZoom: () => zoom,
            getTargetZoom: () => zoom,
            isPanning: () => false,
            beginPan,
            followPan: vi.fn(),
            endPan,
            zoomByDelta,
        },
        zoomByDelta,
        beginPan,
        endPan,
        setZoom: (level) => {
            zoom = level
        },
    }
}

test('产出 20 条绑定：视口四条、回溯两条、工具切换十四条、杂项两条', () => {
    const { viewport } = fakeViewport()

    const bindings = createGlobalBindingsOfCanvas({ viewport })

    expect(bindings.map((binding) => binding.when.form)).toEqual([
        'press',
        'release',
        'abort',
        'wheel',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'press',
        'click',
        'press',
    ])
    // 悬停三行已下沉到默认工具，本表不再有悬停
    expect(bindings.every((binding) => binding.when.form !== 'hover')).toBe(true)
    // 视口四条不看修饰键
    expect(bindings.slice(0, 4).map((binding) => binding.when.modifiers)).toEqual(['*', '*', '*', '*'])
    // 回溯精确匹配 ctrl；数字与字母键精确匹配
    expect(bindings.slice(4, 18).map((binding) => ('key' in binding.when ? binding.when.key : undefined))).toEqual([
        'z',
        'y',
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '0',
        'd',
        'e',
    ])
    expect(bindings.slice(4, 18).map((binding) => binding.when.modifiers)).toEqual([
        'ctrl',
        'ctrl',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
    ])
    // 杂项：右键任意命中；Esc 不看修饰键
    expect(bindings[18]?.when).toMatchObject({ device: 'pointer', key: 'right', form: 'click', modifiers: '*' })
    expect(bindings[19] && ('key' in bindings[19].when ? bindings[19].when.key : undefined)).toBe('escape')
    expect(bindings[19]?.when.modifiers).toBe('*')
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

    wheel?.run(observe({ renderedPosition: { x: 42, y: 17 }, wheelDelta: -120 }))

    expect(zoomByDelta).toHaveBeenCalledTimes(1)
    expect(zoomByDelta).toHaveBeenCalledWith(-120, { x: 42, y: 17 })
})

test('滚轮绑定：锚点取自观测的渲染坐标，模型坐标不参与', () => {
    const { viewport, zoomByDelta } = fakeViewport()
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })

    wheel?.run(observe({ renderedPosition: { x: 7, y: 9 }, modelPosition: { x: 500, y: 500 }, wheelDelta: 100 }))

    expect(zoomByDelta).toHaveBeenCalledWith(100, { x: 7, y: 9 })
})

test('滚轮绑定：反馈显示目标缩放而非缓动前旧级别', () => {
    const { viewport, zoomByDelta } = fakeViewport(1)
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })
    zoomByDelta.mockReturnValue(1.234)

    wheel?.run(observe({ wheelDelta: 100 }))

    expect(zoomByDelta).toHaveBeenCalledTimes(1)
    expect(fakePresentPointerFeedback).toHaveBeenCalledTimes(1)
    expect(fakePresentPointerFeedback).toHaveBeenCalledWith('123%')
})

test('滚轮放大：反馈显示钳制后的目标缩放百分比', () => {
    const { viewport, zoomByDelta } = fakeViewport(1)
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })
    zoomByDelta.mockReturnValue(1.5)

    wheel?.run(observe({ wheelDelta: -120 }))

    expect(fakePresentPointerFeedback).toHaveBeenCalledWith('150%')
})

test('滚轮缩回：反馈显示钳制后的目标缩放百分比', () => {
    const { viewport, zoomByDelta } = fakeViewport(2)
    const [, , , wheel] = createGlobalBindingsOfCanvas({ viewport })
    zoomByDelta.mockReturnValue(0.75)

    wheel?.run(observe({ wheelDelta: 120 }))

    expect(fakePresentPointerFeedback).toHaveBeenCalledWith('75%')
})

test('右键单击：节点上的单击也退出工具，一次单击只退出一次', () => {
    const { viewport } = fakeViewport()
    const bindings = createGlobalBindingsOfCanvas({ viewport })

    bindings[18]?.run(observe({ hit: { kind: 'node', id: 'n1' } }))

    expect(fakeDeactivate).toHaveBeenCalledTimes(1)
})

test('Esc 退出当前工具，不看修饰键', () => {
    const { viewport } = fakeViewport()
    const bindings = createGlobalBindingsOfCanvas({ viewport })

    bindings[19]?.run(observe())

    expect(fakeDeactivate).toHaveBeenCalledTimes(1)
})

test('Ctrl+Z 撤销、Ctrl+Y 重做：各触发一次', async () => {
    const { viewport } = fakeViewport()
    const bindings = createGlobalBindingsOfCanvas({ viewport })

    await bindings[4]?.run(observe())
    await bindings[5]?.run(observe())

    expect(fakeUndo).toHaveBeenCalledTimes(1)
    expect(fakeRedo).toHaveBeenCalledTimes(1)
})
