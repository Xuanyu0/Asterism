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

/** 读回级别与上次写入级别的同一性容差；超出即认为视口被外部改动。 */
const ZOOM_EPSILON = 1e-9

/** 相机原语：能力对渲染层的全部要求。 */
export interface ViewportPrimitives {
    /** 当前缩放级别 */
    getZoom(): number
    /** 缩放级别的截断范围；`null` 表示渲染层未挂载，缩放不生效 */
    getZoomLimits(): { min: number; max: number } | null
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
 * @param primitives - 读写视口的原语，通常指向 `useRenderer` 的同名出口
 * @returns 相机能力实例
 */
export function createViewport(primitives: ViewportPrimitives): Viewport {
    /** 上一次跟随的位置；null 表示没有进行中的平移会话。 */
    let lastPan: Point | null = null

    /**
     * 不受截断约束的缩放级别；null 表示尚未从真实级别初始化。
     *
     * @remarks
     * 溢出端点时只记录越界那一格的结果，继续朝同侧滚不再累加；反向滚从该值起算，
     * 真实级别由它截断得到。这样往返路径可逆，100% 不会被滚轮格数跳过。
     */
    let virtualZoom: number | null = null

    /** 上一次经 `zoomTo` 写入的真实级别；与读回值不一致说明视口被外部改动。 */
    let lastAppliedZoom: number | null = null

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

        const limits = primitives.getZoomLimits()
        if (limits === null) return

        const real = primitives.getZoom()
        // 读回值与上次写入值不一致，说明视口被外部改动（复位、搜索定位、初始挂载）：虚拟级别以真实级别为准
        let current = virtualZoom
        if (current === null || lastAppliedZoom === null || Math.abs(real - lastAppliedZoom) > ZOOM_EPSILON) {
            current = real
        }

        const next = current * Math.exp(-delta * ZOOM_PER_DELTA)

        // 已在端点且继续朝外滚：不累加溢出量，反向第一格才能落回越界前的值
        if (current <= limits.min && next < current) {
            virtualZoom = current
            return
        }
        if (current >= limits.max && next > current) {
            virtualZoom = current
            return
        }

        const applied = Math.min(limits.max, Math.max(limits.min, next))
        virtualZoom = next
        primitives.zoomTo(applied, anchor)
        lastAppliedZoom = applied
    }

    return { getZoom, isPanning, beginPan, followPan, endPan, zoomByDelta }
}
