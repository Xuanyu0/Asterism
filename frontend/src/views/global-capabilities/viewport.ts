/**
 * 相机能力：平移会话、滚轮缩放与当前级别的读取。
 *
 * @remarks
 * 只算视口"该变成什么样"，平移与缩放经注入的原语落到渲染层：
 * 本模块不 import `cytoscape`、不持有实例、不读 DOM。
 * 滚动量由捕获者归一为像素量级，换算成缩放级别是本模块的职责。
 */

import type { Point } from '@/input/types'

/** 每单位滚动量对应的缩放指数；向上滚放大、向下滚缩小。 */
const ZOOM_PER_DELTA = 0.0014

/** 相机原语：能力对渲染层的全部要求。 */
export interface ViewportPrimitives {
    /** 当前缩放级别 */
    getZoom(): number
    /** 按渲染坐标位移平移视口 */
    panBy(delta: Point): void
    /** 缩放到指定级别，锚点为渲染坐标 */
    zoomTo(level: number, anchor: Point): void
}

/** 相机能力：平移会话与滚轮缩放。 */
export interface Viewport {
    /** 级别由原语直接给出，能力不缓存 */
    getZoom(): number
    /** 是否有进行中的平移会话 */
    isPanning(): boolean
    /** 开始平移，记录起点 */
    beginPan(position: Point): void
    /** 跟随平移；没有进行中的会话时忽略 */
    followPan(position: Point): void
    /** 结束平移，清空起点 */
    endPan(): void
    /** 按滚动量与锚点缩放 */
    zoomByDelta(delta: number, anchor: Point): void
}

/**
 * 创建相机能力。
 *
 * @param primitives - 读写视口的三个原语，通常指向 `useRenderer` 的同名出口
 * @returns 相机能力实例
 */
export function createViewport(primitives: ViewportPrimitives): Viewport {
    /** 上一次跟随的位置；null 表示没有进行中的平移会话。 */
    let lastPan: Point | null = null

    function getZoom(): number {
        return primitives.getZoom()
    }

    function isPanning(): boolean {
        return lastPan !== null
    }

    function beginPan(position: Point): void {
        lastPan = position
    }

    function followPan(position: Point): void {
        if (lastPan === null) return

        primitives.panBy({ x: position.x - lastPan.x, y: position.y - lastPan.y })
        lastPan = position
    }

    function endPan(): void {
        lastPan = null
    }

    function zoomByDelta(delta: number, anchor: Point): void {
        if (delta === 0) return

        primitives.zoomTo(primitives.getZoom() * Math.exp(-delta * ZOOM_PER_DELTA), anchor)
    }

    return { getZoom, isPanning, beginPan, followPan, endPan, zoomByDelta }
}
