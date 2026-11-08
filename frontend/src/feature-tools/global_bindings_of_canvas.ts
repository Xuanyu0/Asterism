/**
 * 画布级全局绑定表：与激活工具无关、任何时刻都生效的画布操作。
 *
 * @remarks
 * 相机通道分两处：中键三条绑定只开合平移会话，跟手来自捕获者的无条件移动出口（不查表）；
 * 滚轮只带滚动量，锚点取自输入状态单例的指针快照。
 * 悬停事件只在命中变化时到达：命中节点就声明它，离开节点即清空。
 * 瞬时反馈由绑定直接调用注入的呈现函数，不经过分派器。
 * 右键与键盘的语义定死在本表：退出工具、确认 / 清空选中、撤销 / 重做，
 * 渲染层与装配层不再各留一套。长按的重复按下由捕获者过滤，绑定侧不判断 `repeat`。
 */

import type { Binding } from '@/input/types'

import { useRenderer } from '@/cytoscape/useRenderer'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { onHover, onKey, onPointer, onWheel } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'
import { useToolMediator } from './mediator'
import { showFlash } from './ui-feedback/flash_feedback'

import type { Viewport } from './capabilities/viewport'

/** 全局绑定表的依赖。 */
export interface GlobalBindingsOfCanvasDependencies {
    /** 提供中键平移与滚轮能力 */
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
    const mediator = useToolMediator()
    const graphOperation = useGraphOperation()

    /** 悬停聚焦 */
    function declareFocus(elementId: string | null): void {
        renderer.setOwnerClasses('hover', elementId === null ? [] : [elementId], 'label-focus')
    }

    return [
        // 指针悬停在节点上淡入聚焦样式
        onHover({ hit: 'node', run: (event) => declareFocus(event.id ?? null) }),
        // 指针离开节点淡出聚焦样式
        onHover({ hit: 'edge', run: () => declareFocus(null) }),
        onHover({ hit: 'none', run: () => declareFocus(null) }),
        // 平移
        onPointer('middle', 'press', {
            modifiers: '*',
            run: () => dependencies.viewport.beginPan(inputState.pointerState().position),
        }),
        onPointer('middle', 'release', { modifiers: '*', run: () => dependencies.viewport.endPan() }),
        onPointer('middle', 'abort', { modifiers: '*', run: () => dependencies.viewport.endPan() }),
        // 缩放
        onWheel({
            run: (event) => {
                dependencies.viewport.zoomByDelta(event.delta ?? 0, inputState.pointerState().position)
            },
            // 反馈缩放等级
            ui: {
                flash: () => {
                    showFlash(`${Math.round(dependencies.viewport.getZoom() * 100)}%`)
                },
            },
        }),
        // 右键单击退出当前工具
        // 任意命中都触发
        onPointer('right', 'click', { modifiers: '*', run: () => mediator.onRightClick() }),
        // 清空多选
        onKey('escape', 'press', { modifiers: '*', run: () => mediator.onClearSelection() }),
        // 确认选中
        onKey('space', 'press', { modifiers: '*', run: () => mediator.onConfirmSelection() }),
        onKey('enter', 'press', { modifiers: '*', run: () => mediator.onConfirmSelection() }),
        // 撤销 / 重做
        onKey('z', 'press', {
            modifiers: 'ctrl',
            run: async () => {
                await graphOperation.undo()
            },
        }),
        onKey('y', 'press', {
            modifiers: 'ctrl',
            run: async () => {
                await graphOperation.redo()
            },
        }),
    ]
}
