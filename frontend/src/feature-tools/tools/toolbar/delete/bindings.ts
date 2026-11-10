/**
 * 删除工具的绑定表。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../../types'

/** 删除工具绑定表所需的动作。 */
export interface DeleteBindingsDependencies {
    currentTargetId(): string | null
    selectNode(nodeId: string | null): void | Promise<void>
    selectEdge(edgeId: string | null): void | Promise<void>
}

/**
 * 创建删除工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层工具的绑定表
 */
export function createDeleteBindings(dependencies: DeleteBindingsDependencies): ToolBindings {
    const { currentTargetId, selectNode, selectEdge } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：标记待删，再点同一节点才删除
            onPointer('left', 'click', { hit: 'node', run: () => selectNode(currentTargetId()) }),
            // 边单击：标记待删，再点同一边才删除
            onPointer('left', 'click', { hit: 'edge', run: () => selectEdge(currentTargetId()) }),
        ]],
    ])
}
