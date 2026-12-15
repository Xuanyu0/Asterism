/**
 * 位置播放：按时间进度逐帧求插值位置，交给调用方的帧钩子。
 *
 * @remarks
 * 只做时间推进与位置插值，不触碰渲染层，也不读写图数据。
 */

import type { NodePosition } from '@my-project/graph-engine'

/** 位置插值缓动。 */
export type MotionEasing = 'linear' | 'ease-out'

/** 拾取吸附与取消回弹共用的播放时长（毫秒）。 */
export const NODE_GLIDE_DURATION_MS = 50

/** 位置播放配置。 */
export interface MotionPlaybackOptions {
    /** 播放时长（毫秒）；`<= 0` 时首帧直接到达目标。 */
    durationMs: number
    /** 缓动。 */
    easing: MotionEasing
    /** 每帧回调，参数为该帧的插值位置。 */
    onFrame: (position: NodePosition) => void
    /** 到达目标后的回调；`cancel` 时不触发。 */
    onDone?: () => void
}

/** 位置播放句柄。 */
export interface MotionPlayback {
    /** 更换目标点；插值仍从原起点按进度推进，下一帧起生效。 */
    retarget(position: NodePosition): void
    /** 停止播放，此后不再触发任何回调。 */
    cancel(): void
}

/**
 * 从 from 播放到 to，每帧产出当前位置交给帧钩子。
 *
 * @remarks
 * 1. 时间基准取首帧时间戳，时长从第一次绘制开始计时。
 * 2. 系统要求减少动态效果时降级为时长 0，首帧直接到达目标。
 *
 * @param from - 起点（模型坐标）
 * @param to - 初始目标点（模型坐标）
 * @param options - 时长、缓动与回调
 * @returns 可重定向或取消的句柄
 */
export function playNodeMotion(from: NodePosition, to: NodePosition, options: MotionPlaybackOptions): MotionPlayback {
    const durationMs = prefersReducedMotion() ? 0 : options.durationMs
    const ease = EASINGS[options.easing]
    let startedAt: number | null = null
    let frameHandle: number | null = null
    let cancelled = false

    const step = (now: number): void => {
        if (cancelled) return

        frameHandle = null
        startedAt ??= now

        const progress = durationMs <= 0 ? 1 : Math.min((now - startedAt) / durationMs, 1)
        options.onFrame(lerpPosition(from, to, ease(progress)))
        if (cancelled) return

        if (progress < 1) {
            frameHandle = requestAnimationFrame(step)
            return
        }

        options.onDone?.()
    }

    frameHandle = requestAnimationFrame(step)

    return {
        retarget(position: NodePosition): void {
            to = position
        },
        cancel(): void {
            cancelled = true
            if (frameHandle !== null) {
                cancelAnimationFrame(frameHandle)
                frameHandle = null
            }
        },
    }
}

const EASINGS: Record<MotionEasing, (progress: number) => number> = {
    linear: (progress) => progress,
    // 三次缓出：起手快、收尾缓
    'ease-out': (progress) => 1 - (1 - progress) ** 3,
}

/** 线性插值两点位置。 */
function lerpPosition(from: NodePosition, to: NodePosition, t: number): NodePosition {
    return {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
    }
}

/** 系统是否处于“减少动态效果”设置下。 */
function prefersReducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
}
