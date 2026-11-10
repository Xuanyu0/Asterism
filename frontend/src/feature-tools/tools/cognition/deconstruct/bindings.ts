/**
 * 解构工具的绑定表。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '@/feature-tools/types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '@/feature-tools/types'

/** 解构工具绑定表所需的动作。 */
export interface DeconstructBindingsDependencies {
    currentTargetId(): string | null
    deconstructNode(nodeId: string | null): void | Promise<void>
}

/**
 * 创建解构工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层工具的绑定表
 */
export function createDeconstructBindings(dependencies: DeconstructBindingsDependencies): ToolBindings {
    const { currentTargetId, deconstructNode } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：解构该节点并退出工具
            onPointer('left', 'click', { hit: 'node', run: () => deconstructNode(currentTargetId()) }),
        ]],
    ])
}
