/**
 * 画布级全局绑定表：与激活工具无关、任何时刻都生效的画布操作。
 *
 * @remarks
 * 滚轮事件只带滚动量，锚点取自输入状态单例的指针快照——事件本身不携带坐标。
 * 悬停事件只在命中变化时到达：命中节点就声明它，离开节点即清空。
 * 瞬时反馈由绑定直接调用注入的呈现函数，不经过分派器。
 */

import type { Binding } from '@/input/types'

import { useRenderer } from '@/cytoscape/useRenderer'
import { onHover, onWheel } from '@/input/binding_builders'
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

    /** 悬停聚焦只有节点有对应样式，其余命中一律视为「不聚焦」。 */
    function declareFocus(elementId: string | null): void {
        renderer.setOwnerClasses('hover', elementId === null ? [] : [elementId], 'label-focus')
    }

    return [
        // 三个命中各占一行：进入节点、离开节点（边或空白）是同一个视觉状态的两种迁移
        onHover({ hit: 'node', run: (event) => declareFocus(event.id ?? null) }),
        onHover({ hit: 'edge', run: () => declareFocus(null) }),
        onHover({ hit: 'none', run: () => declareFocus(null) }),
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
