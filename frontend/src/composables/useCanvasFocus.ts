/**
 * 画布视口定位请求的模块级单例：承载一次性 UI 意图。
 *
 * @remarks
 * 调用契约：
 * 1. 写入目标元素 ID 后，Graph.vue 监听并交给 renderer.centerOnElement 执行，
 *    消费后必须清除（clearCanvasFocus），保证同一元素可重复定位。
 * 2. 本状态只描述 UI 意图，不保存 GraphData。
 */

import { ref, type Ref } from 'vue'

/** useCanvasFocus 返回的画布焦点单例 API。 */
interface CanvasFocusAPI {
    /** 画布视口定位请求。null 表示无待处理定位请求。 */
    pendingCanvasFocusId: Ref<string | null>

    /**
     * 发起画布定位请求。
     *
     * @param targetId - 目标节点 / 边的 ID，与渲染元素的 id 一致
     */
    requestCanvasFocus(targetId: string): void

    /** 清除画布定位请求。由消费方（Graph.vue）在执行后调用。 */
    clearCanvasFocus(): void

    /** 画布复位视图请求。true 表示有待处理的复位请求。 */
    pendingResetView: Ref<boolean>

    /** 发起画布复位请求：将视口复位到原点（pan = (0,0)，zoom = 1）。 */
    requestResetView(): void

    /** 清除画布复位请求。由消费方（Graph.vue）在执行后调用。 */
    clearResetView(): void
}

let singleton: CanvasFocusAPI | null = null

/**
 * 取画布焦点模块级单例（懒创建）。
 *
 * @remarks
 * 调用契约：后续调用返回同一实例。
 */
export function useCanvasFocus(): CanvasFocusAPI {
    if (!singleton) {
        singleton = createCanvasFocus()
    }
    return singleton
}

function createCanvasFocus(): CanvasFocusAPI {
    const pendingCanvasFocusId = ref<string | null>(null)

    function requestCanvasFocus(targetId: string): void {
        pendingCanvasFocusId.value = targetId
    }

    function clearCanvasFocus(): void {
        pendingCanvasFocusId.value = null
    }

    const pendingResetView = ref<boolean>(false)

    function requestResetView(): void {
        pendingResetView.value = true
    }

    function clearResetView(): void {
        pendingResetView.value = false
    }

    return {
        pendingCanvasFocusId,
        requestCanvasFocus,
        clearCanvasFocus,
        pendingResetView,
        requestResetView,
        clearResetView,
    }
}
