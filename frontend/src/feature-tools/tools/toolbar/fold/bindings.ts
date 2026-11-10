/**
 * 折叠工具的绑定表。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../../types'

/** 折叠工具绑定表所需的动作。 */
export interface FoldBindingsDependencies {
    currentTargetId(): string | null
    toggleFold(nodeId: string | null): void | Promise<void>
}

/**
 * 创建折叠工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层工具的绑定表
 */
export function createFoldBindings(dependencies: FoldBindingsDependencies): ToolBindings {
    const { currentTargetId, toggleFold } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：折叠或展开该节点的子图
            onPointer('left', 'click', { hit: 'node', run: () => toggleFold(currentTargetId()) }),
        ]],
    ])
}
