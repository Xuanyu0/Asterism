/**
 * 渲染坐标与模型坐标换算（`toModelPosition` / `toRenderedPosition`）的单元测试。
 */

import { toModelPosition, toRenderedPosition } from './cy_coords'

test('pan 与 zoom 都非零时先减平移再除以缩放', () => {
    expect(toModelPosition({ x: 300, y: 220 }, { x: 40, y: 20 }, 2)).toEqual({ x: 130, y: 100 })
})

test('zoom = 1 时只减去平移', () => {
    expect(toModelPosition({ x: 300, y: 220 }, { x: 40, y: 20 }, 1)).toEqual({ x: 260, y: 200 })
})

test('pan = 0 时只除以缩放', () => {
    expect(toModelPosition({ x: 300, y: 220 }, { x: 0, y: 0 }, 2)).toEqual({ x: 150, y: 110 })
})

test('zoom = 1 且 pan = 0 时原样返回', () => {
    expect(toModelPosition({ x: 300, y: 220 }, { x: 0, y: 0 }, 1)).toEqual({ x: 300, y: 220 })
})

test('平移为负、缩放小于 1 时结果按同一式子外扩', () => {
    expect(toModelPosition({ x: 50, y: 50 }, { x: -10, y: -10 }, 0.5)).toEqual({ x: 120, y: 120 })
})

test('toRenderedPosition：先乘缩放再加平移', () => {
    expect(toRenderedPosition({ x: 130, y: 100 }, { x: 40, y: 20 }, 2)).toEqual({ x: 300, y: 220 })
})

test('toRenderedPosition：zoom = 1 时只加平移', () => {
    expect(toRenderedPosition({ x: 260, y: 200 }, { x: 40, y: 20 }, 1)).toEqual({ x: 300, y: 220 })
})

test('toRenderedPosition 与 toModelPosition 互为逆变换', () => {
    const pan = { x: -30, y: 45 }
    const zoom = 1.5
    const rendered = { x: 123, y: 456 }
    expect(toRenderedPosition(toModelPosition(rendered, pan, zoom), pan, zoom)).toEqual(rendered)
})
