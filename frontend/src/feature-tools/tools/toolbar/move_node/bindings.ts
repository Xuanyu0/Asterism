/**
 * 移动工具的绑定表：顶层拾取、`picked` 子工具放置。
 *
 * @remarks
 * 一条绑定一行，整张表可竖着扫；本文件不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { onMove, onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../../types'

import type { Binding } from '@/input/types'
import type { ToolBindings } from '../../../types'

/** 移动工具绑定表所需的动作。 */
export interface MoveNodeBindingsDependencies {
    currentTargetId(): string | null
    /** 拾取节点 */
    pickNode(nodeId: string | null): void
    /** 记录指针的模型坐标 */
    recordPointer(): void
    /** 已拾取时跟随指针刷新预览 */
    followPicked(): void
    /** 在指针处尝试放置 */
    placeAttempt(): void | Promise<void>
}

/**
 * 创建移动工具的绑定表。
 *
 * @param dependencies - 工具侧的动作
 * @returns 顶层与 `picked` 两张绑定表
 */
export function createMoveNodeBindings(dependencies: MoveNodeBindingsDependencies): ToolBindings {
    const { currentTargetId, pickNode, recordPointer, followPicked, placeAttempt } = dependencies

    return new Map<string, readonly Binding[]>([
        [TOP_TOOL, [
            // 节点单击：拾取，进入 picked 子工具
            onPointer('left', 'click', { hit: 'node', run: () => pickNode(currentTargetId()) }),
            // 移动：记录指针的模型坐标，拾取瞬间据此吸附
            onMove({ run: () => recordPointer() }),
        ]],
        ['picked', [
            // 任意单击：尝试放置，失败时保留拾取
            onPointer('left', 'click', { run: () => placeAttempt() }),
            // 移动：跟随指针刷新预览
            onMove({ run: () => followPicked() }),
        ]],
    ])
}
