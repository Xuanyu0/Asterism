/**
 * 工具注册的聚合表：合并常驻工具栏与认知工具两族，供装配层一次性注册。
 *
 * @remarks
 * 是装配层注册工具的唯一入口。
 */

import { toolbarConfig } from './toolbar/config'
import { cognitionConfig } from './cognition/config'

import type { ToolId, ToolEntry } from '../types'

export const toolConfigs: ReadonlyMap<ToolId, ToolEntry> = new Map<ToolId, ToolEntry>([
    ...toolbarConfig,
    ...cognitionConfig,
])
