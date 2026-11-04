/**
 * 说明：
 *
 *     全局单例工具中介者：负责工具注册、激活/取消、事件转发。
 *
 * 调用契约：
 *
 *     1. 同一时刻最多一个激活工具——activate 新工具前自动取消当前。
 *     2. 初始化即激活 default，不存在"无工具"状态；取消工具一律走 deactivate()（恢复 default）。
 *     3. 不直接修改 GraphData——图操作由激活的 handler 经 graphStore 完成。
 */

import { ref, shallowRef, type ShallowRef, type Ref } from 'vue'

import type { NodeId, EdgeId } from '@my-project/graph-engine'

import type { Binding } from '@/input/types'

import type { ToolId, ToolHandler } from './types'
import { useDefaultTool } from './default_tool'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'

/**
 * 说明：
 *
 *     useToolMediator 返回的工具中介者 API。
 *
 * 调用契约：
 *
 *     1. 事件转发只送达当前激活的 handler。
 *     2. 注册表为内部态；外部需要 default 兜底 handler 时用 defaultHandler。
 */
export interface ToolMediatorAPI {
    /** 当前激活工具 id（初始化即 default，不存在"无工具"状态）。 */
    activeToolId: Ref<ToolId>

    /** 当前激活的 handler 引用。 */
    activeHandler: ShallowRef<ToolHandler>

    /** default 兜底 handler（初始化即存在且稳定）。供需要直接读取 default 状态（如浮空窗数据）的视图消费。 */
    defaultHandler: ToolHandler

    /**
     * 说明：
     *
     *     注册工具 handler，供 activate 按 id 激活。
     *
     * 参数：
     *
     *     id — 工具标识
     *     handler — 该工具的事件处理实现
     */
    register(id: ToolId, handler: ToolHandler): void

    /**
     * 说明：
     *
     *     激活指定工具；激活新工具前自动取消当前激活的工具（互斥）。
     *
     * 调用契约：
     *
     *     1. id 未注册时静默返回，当前状态不变。
     *     2. 切换工具时自动关闭浮空窗。
     *
     * 参数：
     *
     *     id — 目标工具标识；取消工具请走 deactivate()
     */
    activate(id: ToolId): void

    /**
     * 说明：
     *
     *     取消当前激活的工具，恢复 default 工具作为 baseline。
     *
     * 调用契约：
     *
     *     1. 调用后必有激活工具（default），不产生"无工具"状态。
     */
    deactivate(): void

    /** 将画布点击事件转发给当前激活工具。 */
    onCanvasClick(pos: { x: number; y: number }): void

    /** 将节点点击事件转发给当前激活工具。 */
    onNodeClick(nodeId: NodeId): void

    /** 将边点击事件转发给当前激活工具。 */
    onEdgeClick(edgeId: EdgeId): void

    /** 将节点双击事件转发给当前激活工具。 */
    onNodeDoubleClick(nodeId: NodeId, modifiers: { altKey: boolean }): void

    /** 将节点悬停事件转发给当前激活工具。 */
    onNodeHover(nodeId: NodeId): void

    /** 将节点悬停离开事件转发给当前激活工具。 */
    onNodeHoverOut(nodeId: NodeId): void

    /** 将框选结束事件转发给当前激活工具。 */
    onBoxSelectionEnded(nodeIds: NodeId[], modifiers: { altKey: boolean }): void

    /** 请求当前激活工具确认选中。 */
    onConfirmSelection(): void

    /** 请求当前激活工具清空选中。 */
    onClearSelection(): void

    /** 画布右键：取消当前工具（最终会恢复为 default）。 */
    onRightClick(): void

    /**
     * 写入全局绑定表。
     *
     * @remarks
     * 首次调用即定稿：重复调用抛错，避免后到者悄悄替换已生效的相机绑定。
     * 不经 `useToolMediator()` 的构造参数注入——该函数有无参调用点，构造参数会退化成“谁先调用谁定表”。
     *
     * @param bindings - 与激活工具无关、始终生效的绑定
     * @throws 全局绑定表已注入过时抛错
     */
    setGlobalBindings(bindings: readonly Binding[]): void

    /**
     * 是否已注入全局绑定表。
     *
     * @returns 已注入为 true；装配层据此守卫重挂载（HMR / 路由重建），避免二次注入中断挂载流程
     */
    hasGlobalBindings(): boolean

    /**
     * 当前激活的绑定。
     *
     * @returns 全局绑定表；工具侧绑定尚未接入，未注入时为空数组
     */
    activeBindings(): readonly Binding[]
}

let singleton: ToolMediatorAPI | null = null

/**
 * 说明：
 *
 *     获取全局唯一工具中介者实例（懒创建）。
 *
 * 调用契约：
 *
 *     1. 无前置初始化（createMediator 会创建 default handler 与浮空窗单例，
 *        二者内部使用 graphStore 模块级单例）。
 *     2. 后续调用返回同一实例。
 */
export function useToolMediator(): ToolMediatorAPI {
    if (!singleton) {
        singleton = createMediator()
    }
    return singleton
}

/**
 * 造一份独立的中介者实例；不注册为单例。
 *
 * @returns 独立的工具中介者，内部自带 default 工具并已激活
 */
export function createMediator(): ToolMediatorAPI {
    // ── 状态 ──

    const handlerRegistry: Map<ToolId, ToolHandler> = new Map()

    /** 全局绑定表；null 表示尚未注入，注入一次即定稿。 */
    let globalBindings: readonly Binding[] | null = null

    // 自动注册 default 兜底 handler 并初始激活——不存在"无工具"状态
    const defaultHandler = useDefaultTool()
    handlerRegistry.set('default', defaultHandler)

    const activeToolId: Ref<ToolId> = ref<ToolId>('default')
    const activeHandler: ShallowRef<ToolHandler> = shallowRef<ToolHandler>(defaultHandler)
    defaultHandler.activate()

    function register(id: ToolId, handler: ToolHandler): void {
        handlerRegistry.set(id, handler)
    }

    function setGlobalBindings(bindings: readonly Binding[]): void {
        if (globalBindings !== null) {
            throw new Error('[useToolMediator] 全局绑定表只能注入一次：首次注入即定稿')
        }

        globalBindings = bindings
    }

    function activeBindings(): readonly Binding[] {
        return globalBindings ?? []
    }

    function hasGlobalBindings(): boolean {
        return globalBindings !== null
    }

    function activate(id: ToolId): void {
        // 未注册 id 回退 default——契约：不存在"无工具"状态
        const handler = handlerRegistry.get(id)
        if (!handler) {
            deactivate()
            return
        }

        activeHandler.value.deactivate()
        handler.activate()
        activeToolId.value = id
        activeHandler.value = handler

        // 切换工具时自动关闭浮空窗，避免旧浮空窗在非 default 工具下 Confirm 静默失败
        useFloatingWindow().close()
    }

    function deactivate(): void {
        activeHandler.value.deactivate()

        // 恢复 default 工具作为 baseline（createMediator 已注册，保证存在）
        const baselineHandler = handlerRegistry.get('default')!
        baselineHandler.activate()
        activeToolId.value = 'default'
        activeHandler.value = baselineHandler
    }

    // ── 事件转发 ──

    // 事件槽可返回 Promise（handler 异步化）：转发为 fire-and-forget，但须消费拒绝，否则异常静默丢失
    function catchHandlerRejection(toolId: ToolId, result: void | Promise<void>): void {
        if (result instanceof Promise) {
            result.catch((error: unknown) => {
                reportToolHandlerRejection(toolId, error)
            })
        }
    }

    function onCanvasClick(pos: { x: number; y: number }): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.onCanvasClick?.(pos))
    }

    function onNodeClick(nodeId: NodeId): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.onNodeClick?.(nodeId))
    }

    function onEdgeClick(edgeId: EdgeId): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.onEdgeClick?.(edgeId))
    }

    function onNodeDoubleClick(nodeId: NodeId, modifiers: { altKey: boolean }): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.onNodeDoubleClick?.(nodeId, modifiers))
    }

    function onNodeHover(nodeId: NodeId): void {
        activeHandler.value?.onNodeHover?.(nodeId)
    }

    function onNodeHoverOut(nodeId: NodeId): void {
        activeHandler.value?.onNodeHoverOut?.(nodeId)
    }

    function onBoxSelectionEnded(nodeIds: NodeId[], modifiers: { altKey: boolean }): void {
        catchHandlerRejection(
            activeToolId.value,
            activeHandler.value?.multiSelection?.onBoxSelectionEnded(nodeIds, modifiers),
        )
    }

    function onConfirmSelection(): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.multiSelection?.onConfirm())
    }

    function onClearSelection(): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.multiSelection?.onClear())
    }

    function onRightClick(): void {
        deactivate()
    }

    const api: ToolMediatorAPI = {
        activeToolId,
        activeHandler,
        defaultHandler,
        register,
        activate,
        deactivate,
        onCanvasClick,
        onNodeClick,
        onEdgeClick,
        onNodeDoubleClick,
        onNodeHover,
        onNodeHoverOut,
        onBoxSelectionEnded,
        onConfirmSelection,
        onClearSelection,
        onRightClick,
        setGlobalBindings,
        hasGlobalBindings,
        activeBindings,
    }
    return api
}
