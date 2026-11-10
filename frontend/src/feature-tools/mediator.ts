/**
 * 全局单例工具中介者：负责工具注册、激活/取消与激活绑定表的合并。
 *
 * @remarks
 * 1. 同一时刻最多一个激活工具——activate 新工具前自动取消当前。
 * 2. 不存在"无工具"状态：取消激活一律走 deactivate()。
 * 3. 不直接修改 GraphData——图操作由激活的 handler 经 graphStore 完成。
 * 4. 事件不经本层转发：分派器按 `activeBindings()` 查表投递，激活绑定表 = 全局表 + 当前子工具的绑定表。
 */

import { ref, shallowRef, type ShallowRef, type Ref } from 'vue'

import { overlaps } from '@/input/binding_match'
import { useInputState } from '@/input/input_state'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { DATA_INTEGRITY_PREFIX, reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { useDefaultTool } from './tools/default_tool/default_tool'
import { TOP_TOOL } from './types'

import type { Binding } from '@/input/types'
import type { ToolId, Tool } from './types'

/** useToolMediator 返回的工具中介者 API。 */
export interface ToolMediatorAPI {
    /** 当前激活工具 id。 */
    activeToolId: Ref<ToolId>

    /** 当前激活的 handler 引用。 */
    activeHandler: ShallowRef<Tool>

    /** 默认工具的 handler，并为浮空窗提供数据。 */
    defaultHandler: Tool

    /** 注册工具 handler，供 activate 按 id 激活；只校验绑定表齐全，冲突校验由 {@link assertBindingConflicts} 统一完成。 */
    register(id: ToolId, handler: Tool): void

    /** 激活指定工具；激活新工具前自动取消当前激活的工具（互斥）。未注册 id 回退默认工具。 */
    activate(id: ToolId): void

    /** 取消当前激活的工具，回到默认工具。 */
    deactivate(): void

    /** 请求当前激活工具确认选中；转发到工具的同名可选方法。 */
    onConfirmSelection(): void

    /** 请求当前激活工具清空选中；转发到工具的同名可选方法。 */
    onClearSelection(): void

    /** 画布右键：取消当前工具。 */
    onRightClick(): void

    /**
     * 写入全局绑定表。
     *
     * @remarks
     * 首次调用即定稿：重复调用抛错，避免后到者悄悄替换已生效的相机绑定。
     * 不经 `useToolMediator()` 的构造参数注入——该函数有无参调用点，构造参数会退化成"谁先调用谁定表"。
     * 只做登记，不做冲突校验：冲突由装配层在注册与注入完成后统一调 {@link assertBindingConflicts}。
     *
     * @param bindings - 与激活工具无关、始终生效的绑定
     * @throws 全局绑定表已注入时抛错
     */
    setGlobalBindings(bindings: readonly Binding[]): void

    /**
     * 是否已注入全局绑定表。
     *
     * @returns 已注入为 true；装配层据此守卫重挂载（HMR / 路由重建），避免二次注入中断挂载流程
     */
    hasGlobalBindings(): boolean

    /**
     * 当前激活的绑定：全局表 + 激活工具 `subTool()` 对应的那张绑定表。
     *
     * @returns 合并后的绑定表；绑定表缺失时按空表处理并走开发者通道报告，不抛错
     */
    activeBindings(): readonly Binding[]

    /**
     * 全量冲突校验：全局表内部、每个工具的每张绑定表内部、全局表与全部工具的绑定表之间，两两不得重叠。
     *
     * @remarks
     * 只在装配层的注册与全局表注入完成后调用一次；分派器首命中即返回，重叠即意味着后一条永远不生效。
     *
     * @throws 任一维度存在重叠绑定
     */
    assertBindingConflicts(): void
}

let singleton: ToolMediatorAPI | null = null

/**
 * 获取全局唯一工具中介者实例（懒创建）。
 *
 * @remarks
 * 无前置初始化（createMediator 会创建默认工具 handler 与浮空窗单例，二者内部使用 graphStore 模块级单例）。
 *
 * @returns 全应用唯一的中介者实例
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
 * @returns 独立的工具中介者，内部自带默认工具并已激活
 */
export function createMediator(): ToolMediatorAPI {
    // ── 状态 ──

    const handlerRegistry: Map<ToolId, Tool> = new Map()

    /** 全局绑定表；null 表示尚未注入，注入一次即定稿。 */
    let globalBindings: readonly Binding[] | null = null

    const defaultHandler = useDefaultTool()
    handlerRegistry.set('default', defaultHandler)

    const activeToolId: Ref<ToolId> = ref<ToolId>('default')
    const activeHandler: ShallowRef<Tool> = shallowRef<Tool>(defaultHandler)
    defaultHandler.activate()

    const inputState = useInputState()

    function register(id: ToolId, handler: Tool): void {
        if (!handler.bindings.has(TOP_TOOL)) {
            throw new Error(`[useToolMediator] 工具 "${id}" 缺少顶层工具的绑定表 "${TOP_TOOL}"`)
        }

        const subToolName = handler.subTool()
        if (subToolName !== null && !handler.bindings.has(subToolName)) {
            throw new Error(`[useToolMediator] 工具 "${id}" 的子工具 "${subToolName}" 没有对应的绑定表`)
        }

        handlerRegistry.set(id, handler)
    }

    function setGlobalBindings(bindings: readonly Binding[]): void {
        if (globalBindings !== null) {
            throw new Error('[useToolMediator] 全局绑定表只能注入一次：首次注入即定稿')
        }

        globalBindings = bindings
    }

    function activeBindings(): readonly Binding[] {
        const subToolName = activeHandler.value.subTool()
        const activeToolBindings = activeHandler.value.bindings.get(subToolName ?? TOP_TOOL)
        if (activeToolBindings === undefined) {
            reportMissingBindings(activeToolId.value, subToolName)
            return globalBindings ?? []
        }

        return [...(globalBindings ?? []), ...activeToolBindings]
    }

    function assertBindingConflicts(): void {
        const global = globalBindings ?? []
        assertNoOverlapWithin(global, '全局绑定表')

        for (const [id, handler] of handlerRegistry) {
            for (const [bindingsKey, bindings] of handler.bindings) {
                const context =
                    bindingsKey === TOP_TOOL
                        ? `工具 "${id}" 的顶层绑定表`
                        : `工具 "${id}" 的子工具 "${bindingsKey}" 绑定表`
                assertNoOverlapWithin(bindings, context)
                assertNoOverlap(bindings, global, `${context} 与全局绑定表`)
            }
        }
    }

    function hasGlobalBindings(): boolean {
        return globalBindings !== null
    }

    function activate(id: ToolId): void {
        // 未注册 id 回退默认工具
        const handler = handlerRegistry.get(id)
        if (!handler) {
            deactivate()
            return
        }

        activeHandler.value.deactivate()
        handler.activate()
        activeToolId.value = id
        activeHandler.value = handler

        // 工具栏按钮切换工具不经过分派器，订阅方需知道激活绑定表已换
        inputState.notify()

        // 切换工具时自动关闭浮空窗，避免旧浮空窗在非默认工具下 Confirm 静默失败
        useFloatingWindow().close()
    }

    function deactivate(): void {
        activeHandler.value.deactivate()

        // createMediator 已注册默认工具，保证存在
        const baselineHandler = handlerRegistry.get('default')!
        baselineHandler.activate()
        activeToolId.value = 'default'
        activeHandler.value = baselineHandler

        inputState.notify()
    }

    // ── 语义入口 ──

    // 语义入口的 handler 方法可返回 Promise：fire-and-forget 但须消费拒绝，否则异常静默丢失
    function catchHandlerRejection(toolId: ToolId, result: void | Promise<void>): void {
        if (result instanceof Promise) {
            result.catch((error: unknown) => {
                reportToolHandlerRejection(toolId, error)
            })
        }
    }

    // 这两个入口还被通知面板的确认按钮直接调用，不经分派器，故拒绝捕获必须留在中介者内部
    function onConfirmSelection(): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.onConfirmSelection?.())
    }

    function onClearSelection(): void {
        catchHandlerRejection(activeToolId.value, activeHandler.value?.onClearSelection?.())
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
        onConfirmSelection,
        onClearSelection,
        onRightClick,
        setGlobalBindings,
        hasGlobalBindings,
        activeBindings,
        assertBindingConflicts,
    }
    return api
}

/** 单表内部重叠断言：同一张表里两条绑定不得命中同一次输入。 */
function assertNoOverlapWithin(bindings: readonly Binding[], context: string): void {
    for (let left = 0; left < bindings.length; left += 1) {
        for (let right = left + 1; right < bindings.length; right += 1) {
            if (overlaps(bindings[left]!.when, bindings[right]!.when)) {
                throw new Error(`[useToolMediator] ${context} 内部存在重叠绑定`)
            }
        }
    }
}

/** 两张表之间的重叠断言：任意两条绑定不得命中同一次输入。 */
function assertNoOverlap(a: readonly Binding[], b: readonly Binding[], context: string): void {
    for (const left of a) {
        for (const right of b) {
            if (overlaps(left.when, right.when)) {
                throw new Error(`[useToolMediator] ${context} 存在重叠绑定`)
            }
        }
    }
}

/** 绑定表缺失的开发者通道报告；按空表处理，不抛错。 */
function reportMissingBindings(toolId: ToolId, subToolName: string | null): void {
    const target = subToolName === null ? '顶层工具' : `子工具 "${subToolName}"`
    console.error(`${DATA_INTEGRITY_PREFIX} [TOOL_BINDINGS_MISSING] 工具 "${toolId}" 的${target}没有绑定表`)
}
