/**
 * 工具切换：已激活则取消，否则激活。
 *
 * @remarks
 * 按钮点击与快捷键共用这一条语义，保证 UI 状态与激活状态同源。
 */

import { useToolMediator } from '../../mediator'
import { toolbarConfig } from './config'

import type { ToolId } from '../../types'

/** 当前可见的模式工具 id，顺序即模式工具栏从左到右。 */
export const visibleModeToolIds: readonly ToolId[] = [...toolbarConfig.entries()]
    .filter(([, entry]) => entry.visible !== false && entry.group !== 'fixedTool')
    .map(([id]) => id)

/**
 * 切换指定工具的激活状态。
 *
 * @param id - 目标工具
 */
export function toggleTool(id: ToolId): void {
    const mediator = useToolMediator()

    if (mediator.activeToolId.value === id) {
        mediator.deactivate()
    } else {
        mediator.activate(id)
    }
}

/**
 * 切换模式工具栏第 index 个工具。
 *
 * @remarks
 * 没有对应工具时静默：数字键多于当前模式工具数量时什么都不发生。
 *
 * @param index - 从 0 开始的模式工具栏位置
 */
export function toggleModeToolAt(index: number): void {
    const id = visibleModeToolIds[index]
    if (id) toggleTool(id)
}
