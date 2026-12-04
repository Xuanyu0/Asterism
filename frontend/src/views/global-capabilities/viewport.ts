/**
 * 相机能力：平移会话、滚轮缩放与当前级别的读取。
 *
 * @remarks
 * 只算视口"该变成什么样"，平移与缩放经注入的原语落到渲染层：
 * 本模块不 import `cytoscape`、不持有实例、不读 DOM。
 * 滚动量由捕获者归一为像素量级，换算成缩放级别是本模块的职责。
 * 平移的位移先累积、再在浏览器帧回调里按 {@link PAN_FRAME_STRIDE} 应用，
 * 让画面更新落在显示器刷新周期的整数倍上，换取帧间隔的均匀。
 */

import type { Point } from '@/input/types'

/** 每单位滚动量对应的缩放指数；向上滚放大、向下滚缩小。 */
const ZOOM_PER_DELTA = 0.0014

/**
 * 平移时每多少个浏览器帧才把累积的位移应用到画布。
 *
 * @remarks
 * 平移的实际帧率 = 显示器刷新率 ÷ 本值，所以它只对特定设备有意义：
 * 160Hz 屏幕刷新率下 2 是 80fps、4 是 40fps，60Hz 下 2 是 30fps。
 * 帧率过高而设备合成能力不足时，每帧都在追垂直同步，画面反而抖动；
 * 帧率过低则平移步进明显。默认 2 是 160Hz 显示器上的折中值，换设备要重新实测。
 * 取 1 等于每帧都应用。
 * 
 * @TODO
 * 未来放进设置面板中，以供用户手动调整
 */
const PAN_FRAME_STRIDE = 2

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
    /** 已累积但尚未应用到画布的位移。 */
    let pending: Point | null = null
    /** 已经过的浏览器帧数，用来按 {@link PAN_FRAME_STRIDE} 取模。 */
    let frameCount = 0
    /** 已排队的帧回调句柄；null 表示当前没有待处理的帧。 */
    let flushHandle: number | null = null

    function getZoom(): number {
        return primitives.getZoom()
    }

    function isPanning(): boolean {
        return lastPan !== null
    }

    function beginPan(position: Point): void {
        lastPan = position
        pending = null
    }

    function followPan(position: Point): void {
        if (lastPan === null) return

        if (pending === null) pending = { x: 0, y: 0 }
        pending.x += position.x - lastPan.x
        pending.y += position.y - lastPan.y
        lastPan = position

        if (flushHandle === null) flushHandle = requestAnimationFrame(applyPendingOnFrame)
    }

    function endPan(): void {
        cancelScheduledFlush()
        // 会话结束前把没来得及应用的位移补上，否则画布会停在滞后的位置
        applyPending()
        lastPan = null
    }

    function zoomByDelta(delta: number, anchor: Point): void {
        if (delta === 0) return

        primitives.zoomTo(primitives.getZoom() * Math.exp(-delta * ZOOM_PER_DELTA), anchor)
    }

    /** 每帧调用一次：到达 {@link PAN_FRAME_STRIDE} 的倍数才应用累积位移，否则排下一帧。 */
    function applyPendingOnFrame(): void {
        flushHandle = null
        frameCount++

        if (frameCount % PAN_FRAME_STRIDE !== 0) {
            if (pending !== null) flushHandle = requestAnimationFrame(applyPendingOnFrame)
            return
        }

        applyPending()
    }

    function applyPending(): void {
        if (pending === null) return

        primitives.panBy(pending)
        pending = null
    }

    function cancelScheduledFlush(): void {
        if (flushHandle === null) return

        cancelAnimationFrame(flushHandle)
        flushHandle = null
    }

    return { getZoom, isPanning, beginPan, followPan, endPan, zoomByDelta }
}
