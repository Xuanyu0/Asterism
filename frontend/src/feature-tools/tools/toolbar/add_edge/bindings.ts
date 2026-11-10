/**
 * 加边工具的绑定表。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onHover, onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../../types'

/** 加边工具绑定表所需的动作。 */
export interface AddEdgeBindingsDependencies {
    currentTargetId(): string | null
    selectEndpoint(nodeId: string | null): void | Promise<void>
    previewTarget(nodeId: string | null): void
    clearHoverPreview(): void
}

/**
 * 创建加边工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层工具的绑定表
 */
export function createAddEdgeBindings(dependencies: AddEdgeBindingsDependencies): ToolBindings {
    const { currentTargetId, selectEndpoint, previewTarget, clearHoverPreview } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：选为端点，等下一次单击连边
            onPointer('left', 'click', { hit: 'node', run: () => selectEndpoint(currentTargetId()) }),
            // 悬停节点：预览到该节点的边
            onHover({ hit: 'node', run: (event) => previewTarget(event.id ?? null) }),
            // 悬停边：清空预览，恢复真实图
            onHover({ hit: 'edge', run: () => clearHoverPreview() }),
            // 悬停空白：清空预览，恢复真实图
            onHover({ hit: 'none', run: () => clearHoverPreview() }),
        ]],
    ])
}
