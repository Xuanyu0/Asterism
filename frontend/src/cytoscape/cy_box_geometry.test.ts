import { boundingBoxIntersectsRect, clampToRange, normalizeBoxRect } from './cy_box_geometry'

test('四方向拖拽都归一化为同一矩形', () => {
    const expected = { left: 10, top: 20, right: 40, bottom: 60 }

    expect(normalizeBoxRect({ x: 10, y: 20 }, { x: 40, y: 60 })).toEqual(expected)
    expect(normalizeBoxRect({ x: 40, y: 60 }, { x: 10, y: 20 })).toEqual(expected)
    expect(normalizeBoxRect({ x: 40, y: 20 }, { x: 10, y: 60 })).toEqual(expected)
    expect(normalizeBoxRect({ x: 10, y: 60 }, { x: 40, y: 20 })).toEqual(expected)
})

test('零位移的归一化矩形退化为一条边', () => {
    expect(normalizeBoxRect({ x: 7, y: 9 }, { x: 7, y: 9 })).toEqual({ left: 7, top: 9, right: 7, bottom: 9 })
})

test('角接触即算相交', () => {
    const rect = { left: 0, top: 0, right: 10, bottom: 10 }

    expect(boundingBoxIntersectsRect({ x1: 10, y1: 10, x2: 20, y2: 20 }, rect)).toBe(true)
    expect(boundingBoxIntersectsRect({ x1: 10, y1: 0, x2: 20, y2: 10 }, rect)).toBe(true)
    expect(boundingBoxIntersectsRect({ x1: 0, y1: 10, x2: 10, y2: 20 }, rect)).toBe(true)
    expect(boundingBoxIntersectsRect({ x1: -10, y1: -10, x2: 0, y2: 0 }, rect)).toBe(true)
})

test('完全相离的包围盒与矩形不相交', () => {
    const rect = { left: 0, top: 0, right: 10, bottom: 10 }

    expect(boundingBoxIntersectsRect({ x1: 11, y1: 11, x2: 20, y2: 20 }, rect)).toBe(false)
    expect(boundingBoxIntersectsRect({ x1: -20, y1: -20, x2: -1, y2: -1 }, rect)).toBe(false)
    expect(boundingBoxIntersectsRect({ x1: 11, y1: 0, x2: 20, y2: 10 }, rect)).toBe(false)
    expect(boundingBoxIntersectsRect({ x1: 0, y1: -20, x2: 10, y2: -1 }, rect)).toBe(false)
})

test('包围盒被矩形完全包含时相交', () => {
    const rect = { left: 0, top: 0, right: 100, bottom: 100 }

    expect(boundingBoxIntersectsRect({ x1: 40, y1: 40, x2: 60, y2: 60 }, rect)).toBe(true)
})

test('矩形被包围盒完全包含时相交', () => {
    const rect = { left: 40, top: 40, right: 60, bottom: 60 }

    expect(boundingBoxIntersectsRect({ x1: 0, y1: 0, x2: 100, y2: 100 }, rect)).toBe(true)
})

test('clamp 越界被夹到容器边界内', () => {
    expect(clampToRange(-5, 200)).toBe(0)
    expect(clampToRange(205, 200)).toBe(200)
    expect(clampToRange(50, 200)).toBe(50)
    expect(clampToRange(0, 200)).toBe(0)
    expect(clampToRange(200, 200)).toBe(200)
})
