/**
 * 默认工具的绑定表：由中介者在构造期注册，是 “表归配置” 的唯一例外。
 *
 * @remarks
 * 例外理由：默认工具由中介者构造期自动注册。若把这张表并入族级 config，会形成
 * “mediator → config → 工具 → mediator” 的循环依赖，故保留在此由中介者直接取用。
 * 表内命令直接调用默认工具的懒单例；一条绑定一行，整张表可竖着扫。
 * 本文件不受 prettier 格式化（见根 .prettierignore）。
 */

import { onHover, onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../types'

import { useDefaultTool } from './default_tool'

/**
 * 创建默认工具的绑定表。
 *
 * @returns 顶层工具的绑定表
 */
export function createDefaultToolBindings(): ToolBindings {
    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：打开节点浮空窗
            onPointer('left', 'click', { hit: 'node', run: () => useDefaultTool().openNodeAtPointer() }),
            // 边单击：打开边浮空窗
            onPointer('left', 'click', { hit: 'edge', run: () => useDefaultTool().openEdgeAtPointer() }),
            // 节点双击：按引用 / 子图优先级导航
            onPointer('left', 'double-click', { hit: 'node', run: () => useDefaultTool().navigateAtPointer() }),
            // 悬停节点：聚焦该节点的标签
            onHover({ hit: 'node', run: (event) => useDefaultTool().declareFocus(event.id ?? null) }),
            // 悬停边：取消标签聚焦
            onHover({ hit: 'edge', run: () => useDefaultTool().declareFocus(null) }),
            // 悬停空白：取消标签聚焦
            onHover({ hit: 'none', run: () => useDefaultTool().declareFocus(null) }),
        ]],
    ])
}
