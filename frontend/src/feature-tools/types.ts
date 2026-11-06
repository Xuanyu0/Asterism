/**
 * 功能：
 *
 *     工具交互架构的共享类型定义。
 *
 * 总体结构：
 *
 *     1. 工具 ID 类型 — OperationTool / CognitionTool / ArrangementTool / ToolId
 *     2. 共享模型 — ToolNotification（visible / message / onCancel / confirmable / hint）/
 *        ToolHandler（含 multiSelection 多选能力包）/ ToolConfig
 */

import type { Component } from 'vue'

import type { NodeData, EdgeData, NodeId, EdgeId } from '@my-project/graph-engine'

// 服务特定实现的类型
import type { DraftNode } from './tools/toolbar/add_node'

/**
 * 功能：
 *
 *     定义常驻工具栏下平铺的 8 种原子工具。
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
 * 功能：
 *
 *     定义 Cognition 模式下的认知演化操作。
 *
 * 规则：
 *
 *     1. CognitionTool 不直接等于图 CRUD。
 *     2. 这些操作未来通常会进入 Graph Transform Runtime 或 AI Runtime。
 */
export type CognitionTool =
    | 'explore' // 探索
    | 'unearth' // 发掘
    | 'deconstruct' // 解构
    | 'induce' // 归纳
    | 'internalize' // 内化 / 常识化
    | 'diverge' // 发散

/**
 * 功能：
 *
 *     定义 Arrangement 模式下的布局操作。
 *
 * 规则：
 *
 *     1. 每种操作有独立的选择 → 预览 → 确认流程。
 *     2. move 为单节点拖拽，不需要多选。
 *     3. orbit / path 需要选择中心/轴心 + 多个目标节点。
 *     4. adjustDistance / adjustOrbit 为连续微调操作。
 */
export type ArrangementTool =
    | 'move' // 单节点移动
    | 'orbit' // 环绕布局
    | 'path' // 路径布局
    | 'adjustDistance' // 调整距离
    | 'adjustOrbit' // 调整轨道

/**
 * 功能：
 *
 *     全工具联合类型。包含所有可激活的工具 ID。
 */
export type ToolId = OperationTool | CognitionTool | ArrangementTool | 'default'

/**
 * 功能：
 *
 *     工具通知模型。用于展示删除确认等交互提示。
 */
export interface ToolNotification {
    visible: boolean
    message: string
    onCancel(): void
    /** 是否显示「确认」入口。确认动作由装配层调 mediator 执行，通知本身不持有回调。 */
    confirmable?: boolean
    /** 快捷键提示文本，渲染为消息旁的 kbd 徽标。 */
    hint?: string
}

/**
 * 工具处理器接口。每个自包含的工具栏工具实现本接口。
 *
 * @remarks
 * 1. 每个 handler 独立管理内部状态。
 * 2. 事件通过 router 转发到 activeHandler。
 * 3. cursorClass / notification 暴露为计算属性让视图层消费。
 */
export interface ToolHandler {
    id: ToolId
    readonly isActive: boolean

    activate(): void
    deactivate(): void

    // --- 基础交互 ---

    onCanvasClick?(pos: { x: number; y: number }): void | Promise<void>
    onNodeClick?(nodeId: NodeId): void | Promise<void>
    onEdgeClick?(edgeId: EdgeId): void | Promise<void>

    /**
     * 双击节点。
     *
     * @remarks
     * `modifiers` 目前仅占位：装配层照常转发，但没有任何 handler 据此分支。
     *
     * @param nodeId - 被双击的节点
     * @param modifiers - 事件发生时的修饰键状态
     */
    onNodeDoubleClick?(nodeId: NodeId, modifiers: { altKey: boolean }): void | Promise<void>

    onNodeHover?(nodeId: NodeId): void
    onNodeHoverOut?(nodeId: NodeId): void

    /** 确认浮空窗。编辑窗实现返回是否写入成功；草稿实现可不返回。 */
    onConfirm?(label: string, summary: string): void | boolean | Promise<void | boolean>
    onCancel?(): void

    // --- 多选交互 ---

    /**
     * 工具的多选能力：是否接受框选、框选结果如何应用、选中如何确认与清空。
     *
     * @remarks
     * 1. 存在即参与多选，
     * 2. 四个成员成组存在，避免「实现了回调却忘了开关」的半实现。
     * 3. 由 mediator 按活跃工具转发，装配层不直接读取工具内部状态。
     */
    readonly multiSelection?: {
        /**
         * 当前是否接受左键框选。按手势发生时刻求值，工具可在 picked 等状态下临时关闭。
         *
         * @remarks
         * 实现方请用 getter 实现
         */
        readonly isBoxSelectionEnabled: boolean

        /**
         * 框选结束。
         *
         * @param nodeIds - 与框选矩形相交的节点（已去重；边不参与框选）
         * @param modifiers - `altKey` 为真表示“只加不减”（union），否则翻转（flip，见 `capabilities/selection.ts` 的 `applyBox`）
         */
        onBoxSelectionEnded(nodeIds: NodeId[], modifiers: { altKey: boolean }): void | Promise<void>

        /**
         * 确认当前选中。触发源：Space / Enter、通知面板的确认按钮。
         *
         * @remarks
         * 必须幂等：无待确认内容时为空操作（选中为空 / 已进入拾取态 / 提交进行中）。
         * 异步失败经 mediator 的拒绝上报通道处理。
         */
        onConfirm(): void | Promise<void>

        /** 清空当前选中。Esc 触发；只清选中，不退出工具。 */
        onClear(): void
    }

    // --- 杂项 ---

    readonly cursorClass: string | null
    readonly notification: ToolNotification | null

    /** 工具的当前节点草稿。null 表示无草稿。可选——无草稿需求的 handler 不提供。 */
    readonly draftNode?: DraftNode | null
    /** 浮空窗编辑时回调。可选——无草稿编辑需求的 handler 不提供。 */
    updateDraftNode?(patch: Partial<DraftNode>): void

    /** 浮空窗展示数据。null = 无浮空窗。可选——无浮空窗需求的 handler 不提供。 */
    readonly floatingWindowData?: NodeData | EdgeData | null
}

/**
 * 功能：
 *
 *     工具栏按钮的视觉分组。渲染层按组边界自动插入分隔线。
 */
export type ToolGroup = 'node' | 'edgeReal' | 'edgeVirtual' | 'otherTool'

/**
 * 功能：
 *
 *     注册表条目。描述按钮显示信息与处理器工厂。
 */
export interface ToolConfig {
    id: ToolId
    group: ToolGroup
    icon: Component
    iconClass?: string
    label: string
    useTool(): ToolHandler
}
