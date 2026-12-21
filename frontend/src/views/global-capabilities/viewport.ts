/**
 * 相机能力：滚轮缩放、平移会话、缓动与应用级实例。
 *
 * @remarks
 * 只算视口"该变成什么样"，平移与缩放经注入的原语落到渲染层：
 * 本模块不 import cytoscape 库、不持有 Cytoscape 实例、不读 DOM。
 * 滚动量由捕获者归一为像素量级，换算成缩放级别是本模块的职责。
 * 缩放缓动由能力内部的帧循环驱动，消费者只看到 {@link Viewport}。
 */

import type { Point } from '@/input/types'

import { useRenderer } from '@/cytoscape/useRenderer'

/** 每单位滚动量对应的缩放指数；向上滚放大、向下滚缩小。 */
const ZOOM_PER_DELTA = 0.0014

/** 读回级别与上次写入级别的同一性容差；超出即认为视口被外部改动。 */
const ZOOM_EPSILON = 1e-9

/** 缩放缓动的时间常数（毫秒）；越大越黏。 */
const ZOOM_EASING_TAU_MS = 70

/** 目标与显示值的相对误差低于此值时直接吸附并结束缓动。 */
const ZOOM_SETTLE_RATIO = 0.001

/** 首帧没有上一帧时间戳时假定的帧间隔（毫秒）。 */
const ZOOM_FIRST_FRAME_MS = 2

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
    /** 当前缩放目标（经范围钳制）；无进行中的缩放时等于当前级别 */
    getTargetZoom(): number
    /** 是否有进行中的平移会话 */
    isPanning(): boolean
    /** 开始平移，记录起点 */
    beginPan(position: Point): void
    /** 跟随平移；没有进行中的会话时忽略 */
    followPan(position: Point): void
    /** 结束平移，清空起点 */
    endPan(): void
    /**
     * 按滚动量与锚点更新缩放目标；缓动由能力内部的帧循环推进。
     *
     * @returns 钳制后的目标缩放级别；缓动未完成时也返回最终目标而非当前显示级别
     */
    zoomByDelta(delta: number, anchor: Point): number
}

/** 相机能力的模块级实例；null 表示尚未创建。 */
let camera: Viewport | null = null

/**
 * 取全应用唯一的相机能力。
 *
 * @remarks
 * 必须在模块级共享：全局绑定表只注入一次，重复挂载（HMR / 路由重建）若换新实例，
 * 表里开的是旧会话、捕获者的移动出口喂的是新实例，中键平移会静默失效。
 * 各原语都是延后求值，创建时渲染层尚未挂载也可安全持有。
 *
 * @returns 相机能力实例；首次调用时用渲染层单例的原语创建
 */
export function useCanvasViewport(): Viewport {
    if (camera === null) {
        const renderer = useRenderer()
        camera = createViewport({
            getZoom: () => renderer.getZoom(),
            getZoomLimits: () => renderer.getZoomLimits(),
            panBy: (delta) => renderer.panBy(delta),
            zoomTo: (level, anchor) => renderer.zoomTo(level, anchor),
        })
    }

    return camera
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

    /** 缓动的锚点；null 表示没有进行中的缓动。 */
    let pendingAnchor: Point | null = null

    /** 上一帧的时间戳；null 表示本段缓动的首帧。 */
    let lastTickAt: number | null = null

    /** 是否已排入下一帧；防止同一段缓动重复排队。 */
    let framePending = false

    function getZoom(): number {
        return primitives.getZoom()
    }

    function getTargetZoom(): number {
        const limits = primitives.getZoomLimits()
        const real = primitives.getZoom()
        if (limits === null) return real

        // 视口被外部改动（复位、搜索定位、初始挂载）时目标跟随真实级别，不读陈旧虚拟级别
        const target =
            virtualZoom === null || lastAppliedZoom === null || Math.abs(real - lastAppliedZoom) > ZOOM_EPSILON
                ? real
                : virtualZoom
        return clampZoom(target, limits)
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

    function zoomByDelta(delta: number, anchor: Point): number {
        if (delta === 0) return getTargetZoom()

        const limits = primitives.getZoomLimits()
        if (limits === null) return primitives.getZoom()

        const real = primitives.getZoom()
        // 读回值与上次写入值不一致，说明视口被外部改动（复位、搜索定位、初始挂载）：虚拟级别以真实级别为准
        let current = virtualZoom
        if (current === null || lastAppliedZoom === null || Math.abs(real - lastAppliedZoom) > ZOOM_EPSILON) {
            current = real
            lastAppliedZoom = real
        }

        const next = current * Math.exp(-delta * ZOOM_PER_DELTA)

        // 已在端点且继续朝外滚：不累加溢出量，反向第一格才能落回越界前的值
        if (current <= limits.min && next < current) {
            virtualZoom = current
            return clampZoom(current, limits)
        }
        if (current >= limits.max && next > current) {
            virtualZoom = current
            return clampZoom(current, limits)
        }

        virtualZoom = next
        pendingAnchor = anchor
        scheduleFrame()
        return clampZoom(next, limits)
    }

    /** 排入下一帧；已有帧在途时忽略。 */
    function scheduleFrame(): void {
        if (framePending) return

        framePending = true
        requestAnimationFrame(step)
    }

    /** 推进一帧；缓动继续时再排一帧。 */
    function step(now: number): void {
        framePending = false

        if (tick(now)) scheduleFrame()
    }

    /**
     * 推进一帧缩放缓动。
     *
     * @remarks
     * 显示级别按指数衰减追赶目标：`显示 += 差距 × (1 - e^(-dt / τ))`。
     * 该形式帧率无关，连续滚动时目标变化会被下一帧自然吸收，不需要重启动画。
     * 差距低于目标值的 {@link ZOOM_SETTLE_RATIO} 时直接吸附并结束，避免无限逼近。
     *
     * @param now - 当前时间戳（毫秒）
     * @returns 是否还需要下一帧
     */
    function tick(now: number): boolean {
        const limits = primitives.getZoomLimits()
        if (limits === null || virtualZoom === null || pendingAnchor === null) {
            lastTickAt = null
            return false
        }

        const anchor = pendingAnchor
        const real = primitives.getZoom()

        // 读回值与上次写入值不一致，说明视口被外部改动：放弃缓动，虚拟级别以真实级别为准
        if (lastAppliedZoom === null || Math.abs(real - lastAppliedZoom) > ZOOM_EPSILON) {
            virtualZoom = real
            lastAppliedZoom = real
            pendingAnchor = null
            lastTickAt = null
            return false
        }

        const target = clampZoom(virtualZoom, limits)
        const gap = target - real

        // 足够接近：吸附到目标并结束
        if (Math.abs(gap) <= target * ZOOM_SETTLE_RATIO) {
            if (gap !== 0) {
                primitives.zoomTo(target, anchor)
                lastAppliedZoom = target
            }
            pendingAnchor = null
            lastTickAt = null
            return false
        }

        const dt = lastTickAt === null ? ZOOM_FIRST_FRAME_MS : now - lastTickAt
        lastTickAt = now

        const next = real + gap * (1 - Math.exp(-dt / ZOOM_EASING_TAU_MS))
        primitives.zoomTo(next, anchor)
        lastAppliedZoom = next
        return true
    }

    return { getZoom, getTargetZoom, isPanning, beginPan, followPan, endPan, zoomByDelta }
}

/** 把缩放级别钳制到允许范围。 */
function clampZoom(level: number, limits: { min: number; max: number }): number {
    return Math.min(limits.max, Math.max(limits.min, level))
}
