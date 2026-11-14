/**
 * 工具交互架构的共享类型定义。
 *
 * @remarks
 * 包含工具标识、工具通知模型、工具逻辑实现契约与工具注册项。
 */

import type { Component } from 'vue'

import type { NodeData, EdgeData } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import type { DraftNode } from './tools/toolbar/add_node/add_node'

/**
 * 工具标识。
 *
 * @remarks
 * 取值是开放集合：由各族的配置表键决定，注册表据此查找与激活。
 * 不在这里枚举具体工具——工具属于哪一族、叫什么，由那一族的 config 声明。
 */
export type ToolId = string

/**
 * 顶层工具在 `ToolBindings` 里的键。
 *
 * @remarks
 * 顶层工具不是子工具。没有子工具时，顶层工具即工具本身，取这张绑定表。
 */
export const TOP_TOOL = 'top'

/**
 * 一个工具的全部绑定表，按子工具名索引。
 *
 * @remarks
 * 键是子工具名；顶层工具用 `TOP_TOOL`。
 * 两者互斥——`subTool()` 有值时取子工具的绑定表，为空时取顶层工具的绑定表。
 */
export type ToolBindings = ReadonlyMap<string, readonly Binding[]>

/** 工具通知模型。用于展示删除确认等交互提示。 */
export interface ToolNotification {
    visible: boolean
    message: string
    onCancel(): void
    /** 是否显示确认入口。确认动作由装配层调 mediator 执行，通知本身不持有回调。 */
    confirmable?: boolean
    /** 快捷键提示文本，渲染为消息旁的 kbd 徽标。 */
    hint?: string
}

/**
 * 工具的逻辑实现：标识 + 生命周期 + 子工具声明 + 浮空窗编辑 + 多选意图 + 指针样式 + 通知。
 *
 * @remarks
 * 1. `onConfirmSelection` / `onClearSelection` 为多选会话预留，当前无实现者。
 * 2. 绑定表不挂在逻辑实现上，由注册项 {@link ToolEntry} 持有；两者合起来是一个 {@link Tool}。
 */
export interface ToolHandler {
    id: ToolId
    readonly isActive: boolean

    /** 激活工具 */
    activate(): void
    /** 取消激活工具，并清掉本工具声明的视觉与预览样式 */
    deactivate(): void

    /**
     * 当前子工具名：由顶层工具的内部状态派生
     *
     * @remarks
     * 返回 null 表示当前没有子工具，取 “顶层工具” `TOP_TOOL` 的绑定表；否则取同名子工具的绑定表。
     */
    subTool(): string | null

    /** 浮空窗确认编辑：把编辑结果写入图数据；返回 false 表示校验失败、窗口保留 */
    onConfirmFloatingWindowEdit?(label: string, summary: string): void | boolean | Promise<void | boolean>
    /** 浮空窗取消编辑：放弃未提交的编辑与草稿，不退出工具 */
    onCancelFloatingWindowEdit?(): void
    /** 浮空窗展示数据。null = 无浮空窗 */
    readonly floatingWindowData?: NodeData | EdgeData | null
    /** 浮空窗字段被变更时回调写回 */
    updateDraftNode?(patch: Partial<DraftNode>): void
    /** 工具新增的节点的草稿。null 表示无草稿 */
    readonly draftNode?: DraftNode | null

    /** 提交多选集给当前（子）工具使用 */
    onConfirmSelection?(): void | Promise<void>
    /** 放弃当前的多选集 */
    onClearSelection?(): void | Promise<void>

    /** 指针样式声明 */
    readonly cursorClass: string | null
    /** 工具给通知面板的信息 */
    readonly notification: ToolNotification | null
}

/**
 * 一个工具：逻辑实现 + 它的完整绑定表。
 *
 * @remarks
 * 注册时由 {@link ToolEntry} 解析一次，之后由中介者持有、不再变化。
 */
export interface Tool {
    /** 工具的逻辑实现。 */
    handler: ToolHandler
    /** 完整绑定表；含 “顶层工具” 与各子工具的绑定表。 */
    bindings: ToolBindings
}

/** 工具栏按钮的视觉分组。渲染层按组边界自动插入分隔线。 */
export type ToolGroup = 'node' | 'edgeReal' | 'edgeVirtual' | 'otherTool'

/**
 * 工具注册项：把一个工具与它的完整绑定表惰性绑定在一起。
 *
 * @remarks
 * 两个取值函数都惰性：注册期才创建逻辑实现与绑定表，config 模块求值期不调用 `handler()`。
 * `handler()` 只承担注册与激活；绑定表的命令直接调用对应工具的懒单例。
 */
export interface ToolEntry {
    /** 取工具的逻辑实现；注册与激活时调用。 */
    handler(): ToolHandler
    /** 取完整绑定表；含 “顶层工具” 与各子工具对应的表。 */
    bindings(): ToolBindings
}

/**
 * 常驻工具栏的注册项：在 {@link ToolEntry} 上追加按钮展示字段。
 */
export interface ToolbarEntry extends ToolEntry {
    /** 是否出现在工具栏；false 时仍注册与启用，只隐藏入口。缺省可见。 */
    visible?: boolean
    /** 视觉分组；渲染层按组边界插入分隔线。 */
    group: ToolGroup
    /** 按钮图标组件。 */
    icon: Component
    /** 悬浮提示文本。 */
    label: string
}
