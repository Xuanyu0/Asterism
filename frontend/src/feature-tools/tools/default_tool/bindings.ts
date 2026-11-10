/**
 * 默认工具的绑定表：点击开浮窗、双击导航、悬停聚焦。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onHover, onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../types'

/** 默认工具绑定表所需的动作。 */
export interface DefaultToolBindingsDependencies {
    currentTargetId(): string | null
    openNodeWindow(nodeId: string | null): void
    openEdgeWindow(edgeId: string | null): void
    navigate(nodeId: string | null): void | Promise<void>
    declareFocus(elementId: string | null): void
}

/**
 * 创建默认工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层工具的绑定表
 */
export function createDefaultToolBindings(dependencies: DefaultToolBindingsDependencies): ToolBindings {
    const { currentTargetId, openNodeWindow, openEdgeWindow, navigate, declareFocus } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：打开节点浮空窗
            onPointer('left', 'click', { hit: 'node', run: () => openNodeWindow(currentTargetId()) }),
            // 边单击：打开边浮空窗
            onPointer('left', 'click', { hit: 'edge', run: () => openEdgeWindow(currentTargetId()) }),
            // 节点双击：按引用 / 子图优先级导航
            onPointer('left', 'double-click', { hit: 'node', run: () => navigate(currentTargetId()) }),
            // 悬停节点：聚焦该节点的标签
            onHover({ hit: 'node', run: (event) => declareFocus(event.id ?? null) }),
            // 悬停边：取消标签聚焦
            onHover({ hit: 'edge', run: () => declareFocus(null) }),
            // 悬停空白：取消标签聚焦
            onHover({ hit: 'none', run: () => declareFocus(null) }),
        ]],
    ])
}
