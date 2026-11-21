/**
 * 认知工具的注册项：以工具 id 为键，条目内惰性声明绑定表。
 *
 * @remarks
 * 目前只有 “解构”。
 */

import { onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '@/feature-tools/types'
import { useDeconstructTool } from './deconstruct/deconstruct'

import type { Binding } from '@/input/types'
import type { ToolId, ToolEntry } from '@/feature-tools/types'

export const cognitionConfig: ReadonlyMap<ToolId, ToolEntry> = new Map<ToolId, ToolEntry>([
    ['deconstruct', {
        handler: () => useDeconstructTool(),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：解构该节点并退出工具
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useDeconstructTool().deconstructAtPointer(data) }),
            ]],
        ]),
    }],
])
