/**
 * 画布相机能力的应用级实例。
 *
 * @remarks
 * 必须在模块级共享：全局绑定表只注入一次，重复挂载（HMR / 路由重建）若换新实例，
 * 表里开的是旧会话、捕获者的移动出口喂的是新实例，中键平移会静默失效。
 * 三个原语都是延后求值，创建时渲染层尚未挂载也可安全持有。
 */

import type { Viewport } from './viewport'

import { useRenderer } from '@/cytoscape/useRenderer'
import { createViewport } from './viewport'

/** 相机能力的模块级实例；null 表示尚未创建。 */
let camera: Viewport | null = null

/**
 * 取全应用唯一的相机能力。
 *
 * @returns 相机能力实例；首次调用时用渲染层单例的三个原语创建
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
