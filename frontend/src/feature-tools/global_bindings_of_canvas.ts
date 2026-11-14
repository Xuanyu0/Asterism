/**
 * 画布级全局绑定表：与激活工具无关、任何时刻都生效的画布操作。
 *
 * @remarks
 * 相机通道分两处：中键三条绑定只开合平移会话，跟手来自捕获者的无条件移动出口（不查表）；
 * 滚轮只带滚动量，锚点取自输入状态单例的指针快照。
 * 瞬时反馈由绑定直接调用注入的呈现函数，不经过分派器。
 * 右键与键盘的语义定死在本表：退出工具、确认 / 清空选中、撤销 / 重做，
 * 渲染层与装配层不再各留一套。长按的重复按下由捕获者过滤，绑定侧不判断 `repeat`。
 * 一条绑定一行说明、一行代码，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import type { Binding } from '@/input/types'

import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { onKey, onPointer, onWheel } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'
import { useToolMediator } from './mediator'
import { showFlash } from './ui-feedback/flash_feedback'

import type { Viewport } from '@/views/global-capabilities/viewport'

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
    const mediator = useToolMediator()
    const graphOperation = useGraphOperation()

    return [
        // 平移：中键按下，记录起点
        onPointer('middle', 'press', { modifiers: '*', run: () => dependencies.viewport.beginPan(inputState.pointerState().position) }),
        // 平移：中键松开，结束会话
        onPointer('middle', 'release', { modifiers: '*', run: () => dependencies.viewport.endPan() }),
        // 平移：指针被系统中止 / 捕获丢失 / 窗口失焦，结束会话
        onPointer('middle', 'abort', { modifiers: '*', run: () => dependencies.viewport.endPan() }),
        // 缩放：按滚动量与指针锚点改级别，并在指针旁显示整数百分比
        onWheel({ run: (event) => dependencies.viewport.zoomByDelta(event.delta ?? 0, inputState.pointerState().position), ui: { flash: () => showFlash(`${Math.round(dependencies.viewport.getZoom() * 100)}%`) } }),
        // 右键单击：退出当前工具，任意命中都触发
        onPointer('right', 'click', { modifiers: '*', run: () => mediator.onRightClick() }),
        // Esc：清空当前多选
        onKey('escape', 'press', { modifiers: '*', run: () => mediator.onClearSelection() }),
        // Space：确认当前选中
        onKey('space', 'press', { modifiers: '*', run: () => mediator.onConfirmSelection() }),
        // Enter：确认当前选中
        onKey('enter', 'press', { modifiers: '*', run: () => mediator.onConfirmSelection() }),
        // Ctrl+Z：撤销最近一次操作
        onKey('z', 'press', { modifiers: 'ctrl', run: async () => { await graphOperation.undo() } }),
        // Ctrl+Y：重做最近一次撤销
        onKey('y', 'press', { modifiers: 'ctrl', run: async () => { await graphOperation.redo() } }),
    ]
}
