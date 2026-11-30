/**
 * 框选能力（`createBoxSelection`）的单元测试：阈值、归一化、遮罩、取消与命中调用。
 *
 * @remarks
 * 渲染层以恒等或仿射 `toModel` / `toScreen` 与假 `nodesInRect` 替换；遮罩落在 jsdom 的 `document.body` 上。
 */

import { createBoxSelection } from './box_selection'

import type { Point } from '@/input/types'
import type { ModelRect } from './box_selection'

function fakePrimitives(
    toModel: (position: Point) => Point = (position) => position,
    toScreen: (model: Point) => Point = (model) => model,
) {
    const nodesInRect = vi.fn<(rect: ModelRect) => string[]>(() => [])
    const session = createBoxSelection({ toModel, toScreen, nodesInRect })

    return { session, nodesInRect }
}

function findOverlay(): HTMLElement | null {
    return document.body.querySelector<HTMLElement>('.box-selection-overlay')
}

/** 包围盒与矩形相交（闭区间，角接触即相交）；命中收集由假原语按此实现。 */
function boundingBoxIntersectsRect(box: { x1: number; y1: number; x2: number; y2: number }, rect: ModelRect): boolean {
    return box.x1 <= rect.right && box.x2 >= rect.left && box.y1 <= rect.bottom && box.y2 >= rect.top
}

afterEach(() => {
    document.body.replaceChildren()
})

test('四方向拖拽归一化为同一模型矩形', () => {
    const expected = { left: 10, top: 20, right: 40, bottom: 60 }
    const { session, nodesInRect } = fakePrimitives()

    session.begin({ x: 10, y: 20 })
    session.progress({ x: 40, y: 60 })
    expect(nodesInRect).toHaveBeenLastCalledWith(expected)

    session.begin({ x: 40, y: 60 })
    session.progress({ x: 10, y: 20 })
    expect(nodesInRect).toHaveBeenLastCalledWith(expected)

    session.begin({ x: 40, y: 20 })
    session.progress({ x: 10, y: 60 })
    expect(nodesInRect).toHaveBeenLastCalledWith(expected)

    session.begin({ x: 10, y: 60 })
    session.progress({ x: 40, y: 20 })
    expect(nodesInRect).toHaveBeenLastCalledWith(expected)
})

test('起点终点各经 toModel 换算后再归一化，且不夹视口', () => {
    const toModel = (position: Point): Point => ({ x: (position.x - 100) / 2, y: (position.y - 50) / 2 })
    const { session, nodesInRect } = fakePrimitives(toModel)

    session.begin({ x: -20, y: -10 })
    session.progress({ x: 40, y: 60 })

    expect(nodesInRect).toHaveBeenCalledWith({ left: -60, top: -30, right: -30, bottom: 5 })
})

test('未达 4px 阈值：progress 隐藏遮罩并返回 null', () => {
    const { session, nodesInRect } = fakePrimitives()

    session.begin({ x: 10, y: 10 })
    expect(session.progress({ x: 12, y: 11 })).toBeNull()
    expect(nodesInRect).not.toHaveBeenCalled()
    expect(findOverlay()).toBeNull()
})

test('越过阈值后回退到未达阈值：遮罩被隐藏', () => {
    const { session } = fakePrimitives()

    session.begin({ x: 10, y: 10 })
    session.progress({ x: 40, y: 60 })
    expect(findOverlay()?.style.display).toBe('block')

    expect(session.progress({ x: 11, y: 11 })).toBeNull()
    expect(findOverlay()?.style.display).toBe('none')
})

test('越过阈值：progress 创建遮罩并更新位置，返回当前框内节点', () => {
    const { session, nodesInRect } = fakePrimitives()
    const ids = ['a', 'b']
    nodesInRect.mockReturnValue(ids)

    session.begin({ x: 10, y: 20 })
    const result = session.progress({ x: 40, y: 60 })

    expect(result).toBe(ids)
    expect(nodesInRect).toHaveBeenCalledWith({ left: 10, top: 20, right: 40, bottom: 60 })

    const overlay = findOverlay()
    expect(overlay).not.toBeNull()
    expect(overlay?.parentElement).toBe(document.body)
    expect(overlay?.style.position).toBe('fixed')
    expect(overlay?.style.pointerEvents).toBe('none')
    expect(overlay?.style.display).toBe('block')
    expect(overlay?.style.left).toBe('10px')
    expect(overlay?.style.top).toBe('20px')
    expect(overlay?.style.width).toBe('30px')
    expect(overlay?.style.height).toBe('40px')
})

test('遮罩屏幕位置由 toScreen(model) 换算得到', () => {
    const toModel = (position: Point): Point => ({ x: position.x / 2, y: position.y / 2 })
    const toScreen = (model: Point): Point => ({ x: model.x * 2 + 5, y: model.y * 2 - 3 })
    const { session } = fakePrimitives(toModel, toScreen)

    session.begin({ x: 0, y: 0 })
    session.progress({ x: 40, y: 60 })

    const overlay = findOverlay()
    expect(overlay?.style.left).toBe('5px')
    expect(overlay?.style.top).toBe('-3px')
    expect(overlay?.style.width).toBe('40px')
    expect(overlay?.style.height).toBe('60px')
})

test('越过阈值：end 以模型矩形调用 nodesInRect 并原样返回其结果', () => {
    const { session, nodesInRect } = fakePrimitives()
    const ids = ['a', 'b']
    nodesInRect.mockReturnValue(ids)

    session.begin({ x: 10, y: 20 })
    session.progress({ x: 40, y: 60 })
    nodesInRect.mockClear()

    expect(session.end({ x: 45, y: 65 })).toBe(ids)
    expect(nodesInRect).toHaveBeenCalledTimes(1)
    expect(nodesInRect).toHaveBeenCalledWith({ left: 10, top: 20, right: 45, bottom: 65 })
    expect(findOverlay()).toBeNull()
})

test('未达阈值：end 返回 null 且不调用 nodesInRect', () => {
    const { session, nodesInRect } = fakePrimitives()

    session.begin({ x: 10, y: 10 })
    expect(session.end({ x: 12, y: 11 })).toBeNull()
    expect(nodesInRect).not.toHaveBeenCalled()
    expect(findOverlay()).toBeNull()
})

test('abort() 清空会话并移除遮罩，end() 返回 null', () => {
    const { session, nodesInRect } = fakePrimitives()

    session.begin({ x: 10, y: 20 })
    session.progress({ x: 40, y: 60 })
    expect(findOverlay()).not.toBeNull()

    session.abort()

    expect(findOverlay()).toBeNull()
    expect(session.end({ x: 40, y: 60 })).toBeNull()
    expect(nodesInRect).toHaveBeenCalledTimes(1)
})

test('命中收集由 nodesInRect 完成：角接触算相交、相离不算', () => {
    const boxes = [
        { id: 'corner', x1: 10, y1: 10, x2: 20, y2: 20 },
        { id: 'apart', x1: 11, y1: 11, x2: 20, y2: 20 },
        { id: 'contains-rect', x1: 0, y1: 0, x2: 100, y2: 100 },
    ]
    const nodesInRect = vi.fn<(rect: ModelRect) => string[]>((rect) =>
        boxes.filter((box) => boundingBoxIntersectsRect(box, rect)).map((box) => box.id),
    )
    const session = createBoxSelection({ toModel: (position) => position, toScreen: (model) => model, nodesInRect })

    session.begin({ x: 0, y: 0 })
    expect(session.progress({ x: 10, y: 10 })).toEqual(['corner', 'contains-rect'])
    expect(nodesInRect).toHaveBeenCalledWith({ left: 0, top: 0, right: 10, bottom: 10 })
})

test('能力不挂任何原生事件监听', () => {
    const addEventListener = vi.spyOn(HTMLDivElement.prototype, 'addEventListener')
    const { session } = fakePrimitives()

    session.begin({ x: 0, y: 0 })
    session.progress({ x: 10, y: 10 })
    session.end({ x: 10, y: 10 })

    expect(addEventListener).not.toHaveBeenCalled()
    addEventListener.mockRestore()
})
