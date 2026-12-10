/**
 * 工具栏按钮的渲染视图模型。
 *
 * @remarks
 * id 来自配置 Map 的键，其余字段来自注册项。
 */

import type { Component } from 'vue'

import type { ToolbarKind, ToolGroup, ToolId } from '@/feature-tools/types'

export interface ToolbarButton {
    id: ToolId
    toolbar: ToolbarKind
    group?: ToolGroup
    icon: Component
    label: string
    /** 快捷键提示；无对应按键时缺省。 */
    shortcut?: string
}
