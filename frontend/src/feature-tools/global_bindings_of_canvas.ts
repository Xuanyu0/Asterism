/**
 * 画布级全局绑定表：与激活工具无关、任何时刻都生效的画布操作。
 *
 * @remarks
 * 滚轮事件只带滚动量，锚点取自输入状态单例的指针快照——事件本身不携带坐标。
 * 移动事件携带 `hover` 与 `id`：悬停到哪个元素就声明哪个，离开即清空。
 * 瞬时反馈由绑定直接调用注入的呈现函数，不经过分派器。
 */

import type { Binding } from '@/input/types'

import { useRenderer } from '@/cytoscape/useRenderer'
import { onMove, onWheel } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'
import { showFlash } from './ui-feedback/flash_feedback'

import type { Viewport } from './capabilities/viewport'

/** 全局绑定表的依赖。 */
export interface GlobalBindingsOfCanvasDependencies {
    /** 相机能力，滚轮的缩放语义由它决定 */
    viewport: Viewport
}

/**
 * 构造画布级全局绑定表。
 *
 * @param dependencies - 绑定所需的相机能力
 * @returns 激活工具之外始终生效的绑定
 */
export function createGlobalBindingsOfCanvas(dependencies: GlobalBindingsOfCanvasDependencies): Binding[] {
    const inputState = useInputState()
    const renderer = useRenderer()

    return [
        onMove({
            run: (event) => {
                const elementId = event.hover === 'none' ? null : (event.id ?? null)
                renderer.setOwnerClasses('hover', elementId === null ? [] : [elementId], 'label-focus')
            },
        }),
        onWheel({
            run: (event) => {
                dependencies.viewport.zoomByDelta(event.delta ?? 0, inputState.pointerState().position)
            },
            // 反馈：读的是缩放完成后的级别；连续滚动时每次执行都刷新同一条
            ui: {
                flash: () => {
                    showFlash(`${Math.round(dependencies.viewport.getZoom() * 100)}%`)
                },
            },
        }),
    ]
}
