/**
 * 画布级全局绑定表：与激活工具无关、任何时刻都生效的画布操作。
 *
 * @remarks
 * 中键的三条绑定只负责开启与结束平移会话；平移锚点与滚轮量取自观测里的渲染坐标与滚动量，不回读输入状态。
 * 反馈由绑定声明为纯数据载荷，分派器在成功后求值并交给出口。
 * 右键与键盘的语义定死在本表：退出工具、确认 / 清空选中、撤销 / 重做。
 * 长按的重复按下由捕获者过滤，绑定侧不判断 `repeat`。
 */

import type { Binding } from '@/input/types'

import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { onKey, onPointer, onWheel } from '@/input/binding_builders'
import { toggleModeToolAt, toggleTool } from './tools/toolbar/toggle_tool'
import { useToolMediator } from './mediator'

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
    const mediator = useToolMediator()
    const graphOperation = useGraphOperation()

    return [
        // 视口绑定
        // 平移：中键按下，记录起点
        onPointer('middle', 'press', { modifiers: '*', run: (data) => dependencies.viewport.beginPan(data.pointer.renderedPosition) }),
        // 平移：中键松开，结束会话
        onPointer('middle', 'release', { modifiers: '*', run: () => dependencies.viewport.endPan() }),
        // 平移：指针被系统中止 / 捕获丢失 / 窗口失焦，结束会话
        onPointer('middle', 'abort', { modifiers: '*', run: () => dependencies.viewport.endPan() }),
        // 缩放：按滚动量与指针锚点改级别，并在指针旁显示整数百分比
        onWheel({ run: (data) => dependencies.viewport.zoomByDelta(data.pointer.wheelDelta, data.pointer.renderedPosition), ui: { feedback: { text: () => `${Math.round(dependencies.viewport.getZoom() * 100)}%` } } }),

        // 操作回溯绑定
        // Ctrl+Z：撤销最近一次操作
        onKey('z', 'press', { modifiers: 'ctrl', run: async () => { await graphOperation.undo() } }),
        // Ctrl+Y：重做最近一次撤销
        onKey('y', 'press', { modifiers: 'ctrl', run: async () => { await graphOperation.redo() } }),

        // 模式工具栏绑定
        // 数字 x：切换模式工具栏从左数第 x 个工具；没有对应工具时静默
        onKey('1', 'press', { run: () => toggleModeToolAt(0) }),
        onKey('2', 'press', { run: () => toggleModeToolAt(1) }),
        onKey('3', 'press', { run: () => toggleModeToolAt(2) }),
        onKey('4', 'press', { run: () => toggleModeToolAt(3) }),
        onKey('5', 'press', { run: () => toggleModeToolAt(4) }),
        onKey('6', 'press', { run: () => toggleModeToolAt(5) }),
        onKey('7', 'press', { run: () => toggleModeToolAt(6) }),
        onKey('8', 'press', { run: () => toggleModeToolAt(7) }),
        onKey('9', 'press', { run: () => toggleModeToolAt(8) }),
        onKey('0', 'press', { run: () => toggleModeToolAt(9) }),

        // 固定工具栏绑定
        // D：切换删除工具
        onKey('d', 'press', { run: () => toggleTool('delete') }),
        // V：切换移动工具
        onKey('v', 'press', { run: () => toggleTool('move') }),

        // 杂项绑定
        // 右键单击：退出当前工具，任意命中都触发
        onPointer('right', 'click', { modifiers: '*', run: () => mediator.onRightClick() }),
        // Esc：清空当前多选
        onKey('escape', 'press', { modifiers: '*', run: () => mediator.onClearSelection() }),
        // Space：确认当前选中
        onKey('space', 'press', { modifiers: '*', run: () => mediator.onConfirmSelection() }),
        // Enter：确认当前选中
        onKey('enter', 'press', { modifiers: '*', run: () => mediator.onConfirmSelection() }),
    ]
}
