/**
 * 加节点工具的绑定表。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onMove, onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../../types'

/** 加节点工具绑定表所需的动作。 */
export interface AddNodeBindingsDependencies {
    /** 在指针处定格草稿 */
    freezeDraftAtPointer(): void
    /** 没有草稿时在指针处刷新占位预览 */
    previewDraftAtPointer(): void
}

/**
 * 创建加节点工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层工具的绑定表
 */
export function createAddNodeBindings(dependencies: AddNodeBindingsDependencies): ToolBindings {
    const { freezeDraftAtPointer, previewDraftAtPointer } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 空白单击：在指针处定格草稿
            onPointer('left', 'click', { hit: 'none', run: () => freezeDraftAtPointer() }),
            // 移动：没有草稿时刷新光标下的占位预览
            onMove({ run: () => previewDraftAtPointer() }),
        ]],
    ])
}
