/**
 * 工具交互架构的共享类型定义。
 *
 * @remarks
 * 包含工具 ID 联合类型、工具通知模型、工具处理器契约与工具栏配置。
 */

import type { Component } from 'vue'

import type { NodeData, EdgeData } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import type { DraftNode } from './tools/toolbar/add_node/add_node'

/**
 * 定义常驻工具栏下平铺的 8 种原子工具。
 */
export type OperationTool =
    | 'add-real-node'
    | 'add-virtual-node'
    | 'add-real-directed'
    | 'add-real-undirected'
    | 'add-virtual-directed'
    | 'add-virtual-undirected'
    | 'delete'
    | 'fold'

/**
 * 定义 Cognition 模式下的认知演化操作。
 *
 * @remarks
 * 1. CognitionTool 不直接等于图 CRUD。
 * 2. 这些操作未来通常会进入 Graph Transform Runtime 或 AI Runtime。
 */
export type CognitionTool =
    | 'explore' // 探索
    | 'unearth' // 发掘
    | 'deconstruct' // 解构
    | 'induce' // 归纳
    | 'internalize' // 内化 / 常识化
    | 'diverge' // 发散

/**
 * 定义 Arrangement 模式下的布局操作。
 *
 * @remarks
 * 1. 每种操作有独立的选择 → 预览 → 确认流程。
 * 2. move 为单节点拖拽，不需要多选。
 * 3. orbit / path 需要选择中心/轴心 + 多个目标节点。
 * 4. adjustDistance / adjustOrbit 为连续微调操作。
 */
export type ArrangementTool =
    | 'move' // 单节点移动
    | 'orbit' // 环绕布局
    | 'path' // 路径布局
    | 'adjustDistance' // 调整距离
    | 'adjustOrbit' // 调整轨道

/** 全工具联合类型。包含所有可激活的工具 ID。 */
export type ToolId = OperationTool | CognitionTool | ArrangementTool | 'default'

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
 * 工具的对外接口：
 * 工具标识 + 生命周期 + 绑定表 + 子工具声明 + 浮空窗编辑接口 + 多选意图 + 指针样式 + 通知。
 *
 * @remarks
 * 1. `onConfirmSelection` / `onClearSelection` 为多选会话预留，当前无实现者。
 */
export interface Tool {
    id: ToolId
    readonly isActive: boolean

    /** 激活工具 */
    activate(): void
    /** 取消激活工具，并清掉本工具声明的视觉与预览样式 */
    deactivate(): void

    /**
     * 为用户交互提供的绑定表
     *
     * @remarks
     * 按子工具名索引；顶层工具用 `TOP_TOOL`
     */
    bindings: ToolBindings
    /**
     * 当前子工具名：由顶层工具的内部状态派生
     *
     * @remarks
     * 返回 null 表示当前没有子工具，取顶层工具 `TOP_TOOL` 的绑定表；否则取同名子工具的绑定表。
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

/** 工具栏按钮的视觉分组。渲染层按组边界自动插入分隔线。 */
export type ToolGroup = 'node' | 'edgeReal' | 'edgeVirtual' | 'otherTool'

/** 注册表条目。描述按钮显示信息与处理器工厂。 */
export interface ToolConfig {
    id: ToolId
    group: ToolGroup
    icon: Component
    iconClass?: string
    label: string
    useTool(): Tool
}
