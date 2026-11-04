/**
 * 容器局部坐标到模型坐标的换算。
 *
 * @remarks
 * Cytoscape 的视口变换是 `容器点位 = 模型点位 × zoom + pan`；
 * 渲染器的命中查询按元素模型位置比较距离，故容器坐标必须先逆变换。
 */

import type { Point } from '@/input/types'

/**
 * 把容器局部坐标换算为模型坐标。
 *
 * @param position - 容器局部像素坐标
 * @param pan - 当前视口平移量（`cy.pan()`）
 * @param zoom - 当前缩放级别（`cy.zoom()`）
 * @returns 同一位置在模型坐标系下的取值
 */
export function toModelPosition(position: Point, pan: Point, zoom: number): Point {
    return { x: (position.x - pan.x) / zoom, y: (position.y - pan.y) / zoom }
}
