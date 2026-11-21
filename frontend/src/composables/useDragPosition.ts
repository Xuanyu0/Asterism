/**
 * 通用的窗口拖拽能力：Pointer Events 拖拽、视口边界钳制、松手边缘吸附，
 * 以及可选的注入式位置持久化。
 *
 * @remarks
 * 1. 默认以 pointer capture 锁定到首个 pointerdown 的目标元素。
 * 2. 拖拽期间实时 clamp 到视口，距视口边缘 ≥ margin。
 * 3. pointerup 时若提供 snap 参数则先执行边缘吸附，再触发 onDragEnd 回调，
 *    若提供 storage 则持久化。
 * 4. 接口不含拖拽 DOM 之外的领域概念：位置的读写与形状校验由调用方注入的
 *    适配器承担，本 composable 不认识存储介质与领域键名。
 */

import type { Ref } from 'vue'
import { ref } from 'vue'

export function useDragPosition(options: {
    /**
     * 位置存储适配器。不提供则不做持久化。
     *
     * read 返回 null 表示无有效位置（缺失或损坏）；write 的失败由适配器自行处理，
     * 本 composable 不感知、不重试。
     */
    storage?: {
        read(): { x: number; y: number } | null
        write(value: { x: number; y: number }): void
    }
    /** 初始位置。 */
    defaultPosition: { x: number; y: number }
    /** 视口边距（px），默认 8。 */
    margin?: number
    /**
     * 边缘吸附参数：
     *
     * @remarks
     * threshold 为距边缘多近时触发吸附的阈值；吸附后贴到距边缘 margin 处。
     */
    snapthreshold?: number
    /** 拖拽结束回调。接收吸附后的最终位置。 */
    onDragEnd?: (pos: { x: number; y: number }) => void
}): {
    /** 当前位置。 */
    position: Ref<{ x: number; y: number }>
    isDragging: Ref<boolean>
    /** 宿主元素引用，绑到拖拽容器的 DOM 元素。 */
    elementRef: Ref<HTMLElement | null>
    /** 拖拽事件处理器。 */
    handlers: {
        onPointerdown: (e: PointerEvent) => void
        onPointermove: (e: PointerEvent) => void
        onPointerup: (e: PointerEvent) => void
    }
    /** 以当前 elementRef 的实际尺寸将位置钳制到视口内。 */
    clampToViewport: () => void
} {
    const { storage, defaultPosition, margin = 8, snapthreshold, onDragEnd } = options

    // setup 阶段同步取回，首帧即落在恢复位置；
    // read 返回 null（缺失或损坏）时静默回退默认位置。
    // 不做视口钳制：尺寸未知，由 clampToViewport 在挂载后负责。
    const position = ref<{ x: number; y: number }>(storage?.read() ?? { ...defaultPosition })
    const elementRef = ref<HTMLElement | null>(null)
    const isDragging = ref(false)

    /** 拖拽时的中间变量，非响应式，拖拽期间有效。 */
    const dragPointerOffset = { x: 0, y: 0 }
    const dragElementSize = { width: 0, height: 0 }

    function clampCardToViewport(x: number, y: number, width: number, height: number): { x: number; y: number } {
        const maxX = Math.max(margin, window.innerWidth - width - margin)
        const maxY = Math.max(margin, window.innerHeight - height - margin)

        return {
            x: Math.min(Math.max(x, margin), maxX),
            y: Math.min(Math.max(y, margin), maxY),
        }
    }

    /**
     * 以当前 elementRef 的实际尺寸将 position 钳制到视口内。
     * 挂载完成与窗口 resize 时调用。
     */
    function clampToViewport(): void {
        const el = elementRef.value
        if (!el) return

        position.value = clampCardToViewport(position.value.x, position.value.y, el.offsetWidth, el.offsetHeight)
    }

    /**
     * 松手后边缘吸附：距视口边缘 ≤ threshold 的轴吸附到 margin。
     *
     * @remarks
     * x / y 两轴独立判定，可只吸附一边；不提供 snap 参数则原样返回。
     */
    function snapToEdges(pos: { x: number; y: number }): {
        x: number
        y: number
    } {
        if (!snapthreshold) return pos

        const { width, height } = dragElementSize
        let { x, y } = pos

        const snapMargin = margin

        if (x < snapthreshold) {
            x = snapMargin
        } else if (x > window.innerWidth - width - snapthreshold) {
            x = window.innerWidth - width - snapMargin
        }

        if (y < snapthreshold) {
            y = snapMargin
        } else if (y > window.innerHeight - height - snapthreshold) {
            y = window.innerHeight - height - snapMargin
        }

        return { x, y }
    }

    /**
     * 拖拽开始：pointer capture 锁定到事件目标（手柄元素），
     * 全部事件定向到手柄，不流向下层画布。
     */
    function onPointerdown(event: PointerEvent): void {
        if (event.button !== 0) return
        ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
        event.preventDefault()

        const el = elementRef.value
        if (el) {
            dragElementSize.width = el.offsetWidth
            dragElementSize.height = el.offsetHeight
        }

        dragPointerOffset.x = event.clientX - position.value.x
        dragPointerOffset.y = event.clientY - position.value.y
        isDragging.value = true
    }

    /** 拖拽中持续更新位置，实时 clamp 到视口。 */
    function onPointermove(event: PointerEvent): void {
        if (!isDragging.value) return

        position.value = clampCardToViewport(
            event.clientX - dragPointerOffset.x,
            event.clientY - dragPointerOffset.y,
            dragElementSize.width,
            dragElementSize.height,
        )
    }

    /**
     * 拖拽结束：先边缘吸附，再调 onDragEnd 回调，最后持久化。
     * pointerup 与 pointercancel 共用。
     */
    function onPointerup(): void {
        if (!isDragging.value) return

        isDragging.value = false
        position.value = snapToEdges(position.value)
        onDragEnd?.(position.value)
        // 有意忽略 write 失败：位置丢失只是体验退化，不上抛打扰核心拖拽逻辑
        storage?.write(position.value)
    }

    return {
        position,
        isDragging,
        elementRef,
        handlers: {
            onPointerdown,
            onPointermove,
            onPointerup,
        },
        clampToViewport,
    }
}
