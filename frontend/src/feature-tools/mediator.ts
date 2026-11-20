/**
 * 全局单例工具中介者：负责工具注册、激活/取消，并按作用域给出当前激活的绑定表。
 *
 * @remarks
 * 1. 同一时刻最多一个激活工具——activate 新工具前自动取消当前。
 * 2. 不存在“无工具”状态：取消激活一律走 deactivate()。
 * 3. 不直接修改 GraphData——图操作由激活的 handler 经 graphStore 完成。
 * 4. 事件不经本层转发：分派器按 `activeBindings()` 给出的 `global` / `tool` 双来源查表投递。
 * 5. 绑定表不挂在工具上：注册时由注册项给出，中介者按注册项取表，故不 import 任何 config。
 * 6. 工具作用域的 “提示” 呈现器由本层建销：作用域键（工具 + 子工具）变化即重建，构造期建一次；全局作用域不建。
 */

import { computed, ref, shallowRef, watch, type ShallowRef, type Ref } from 'vue'

import { overlaps } from '@/input/binding_match'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { DATA_INTEGRITY_PREFIX, reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { createHintBadge } from './ui-hint/hint_badge'
import { useDefaultTool } from './tools/default_tool/default_tool'
import { createDefaultToolBindings } from './tools/default_tool/bindings'
import { TOP_TOOL } from './types'

import type { ActiveBindings, Binding } from '@/input/types'
import type { HintBadge } from './ui-hint/hint_badge'
import type { Tool, ToolEntry, ToolHandler, ToolId } from './types'

/** useToolMediator 返回的工具中介者 API。 */
export interface ToolMediatorAPI {
    /** 当前激活工具 id。 */
    activeToolId: Ref<ToolId>

    /** 当前激活的 handler 引用。 */
    activeHandler: ShallowRef<ToolHandler>

    /** 默认工具的 handler，并为浮空窗提供数据。 */
    defaultHandler: ToolHandler

    /** 激活指定工具；激活新工具前自动取消当前激活的工具（互斥）。未注册 id 回退默认工具。 */
    activate(id: ToolId): void

    /** 取消当前激活的工具，回到默认工具。 */
    deactivate(): void

    /** 注册一个工具注册项；只校验绑定表齐全，冲突校验由 {@link assertBindingConflicts} 统一完成。 */
    register(id: ToolId, entry: ToolEntry): void

    /** 逐条注册工具配置表；重复 id 会在对应那一条抛错。 */
    registerAll(toolConfigs: Iterable<[ToolId, ToolEntry]>): void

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
     * 首次调用即定稿：已注入时忽略后到者，保证重挂载（HMR / 路由重建）幂等。
     * 不经 `useToolMediator()` 的构造参数注入——该函数有无参调用点，构造参数会退化成“谁先调用谁定表”。
     * 只做登记，不做冲突校验：冲突由装配层在注册与注入完成后统一调 {@link assertBindingConflicts}。
     *
     * @param bindings - 与激活工具无关、始终生效的绑定
     */
    setGlobalBindings(bindings: readonly Binding[]): void

    /**
     * 当前激活的绑定，分双来源给出：全局表与激活工具 `subTool()` 对应的那张绑定表。
     *
     * @returns `global` / `tool` 两个只读数组；工具表缺失时走开发者通道报告并以空表兜底，不抛错
     */
    activeBindings(): ActiveBindings

    /**
     * 全量冲突校验：全局表内部、注册项每张绑定表内部、全局表与注册项每张绑定表之间，两两不得重叠。
     *
     * @remarks
     * 只在装配层的注册与全局表注入完成后调用一次；分派器首命中即返回，重叠即意味着后一条永远不生效。
     * 全局表未注入时直接抛错——否则「全局 ↔ 工具」这一维会被静默跳过。
     *
     * @throws 全局表未注入，或任一维度存在重叠绑定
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

    const toolRegistry: Map<ToolId, Tool> = new Map()

    /** 全局绑定表；null 表示尚未注入，注入一次即定稿。 */
    let globalBindings: readonly Binding[] | null = null

    /** 当前工具作用域的 “提示” 呈现器；activate / deactivate 时重建。 */
    let hintBadge: HintBadge | null = null

    const defaultHandler = useDefaultTool()
    // 默认工具由中介者构造期注册：其表不能并入 config，否则 “mediator → config → 工具 → mediator” 成环
    register('default', { handler: () => defaultHandler, bindings: () => createDefaultToolBindings() })

    const activeToolId: Ref<ToolId> = ref<ToolId>('default')
    const activeHandler: ShallowRef<ToolHandler> = shallowRef<ToolHandler>(defaultHandler)
    defaultHandler.activate()

    /**
     * 作用域键：工具 + 子工具。子工具也是作用域的一部分，两者任一变化都要重建提示。
     *
     * @remarks
     * 从注册表项读子工具，而不是从 `activeHandler` 读——切换工具时 `activeToolId` 先变，
     * 用注册表项可避免同一栈内多触发一次重建。子工具的取值必须来自响应式来源，否则本键不会更新。
     */
    const scopeKey = computed(() => {
        const registered = toolRegistry.get(activeToolId.value)
        return `${activeToolId.value}\u0000${registered?.handler.subTool() ?? ''}`
    })

    // 构造期即建一次；此后随作用域同步重建（sync：与 activate / deactivate 同一调用栈内完成）
    watch(scopeKey, rebuildHintBadge, { immediate: true, flush: 'sync' })

    function activate(id: ToolId): void {
        // 未注册 id 回退默认工具
        const registered = toolRegistry.get(id)
        if (!registered) {
            deactivate()
            return
        }

        activeHandler.value.deactivate()
        registered.handler.activate()
        activeToolId.value = id
        activeHandler.value = registered.handler

        // 切换工具时自动关闭浮空窗，避免旧浮空窗在非默认工具下 Confirm 静默失败
        useFloatingWindow().close()
    }

    function deactivate(): void {
        activeHandler.value.deactivate()

        // createMediator 已注册默认工具，保证存在
        const baseline = toolRegistry.get('default')!
        baseline.handler.activate()
        activeToolId.value = 'default'
        activeHandler.value = baseline.handler
    }

    function register(id: ToolId, entry: ToolEntry): void {
        if (toolRegistry.has(id)) {
            throw new Error(`[useToolMediator] 工具 "${id}" 已注册，同一 id 只能注册一次`)
        }

        const handler = entry.handler() // 在这里创建工具全局单例
        const bindings = entry.bindings()

        if (!bindings.has(TOP_TOOL)) {
            throw new Error(`[useToolMediator] 工具 "${id}" 缺少顶层工具的绑定表 "${TOP_TOOL}"`)
        }

        const subToolName = handler.subTool()
        if (subToolName !== null && !bindings.has(subToolName)) {
            throw new Error(`[useToolMediator] 工具 "${id}" 的子工具 "${subToolName}" 没有对应的绑定表`)
        }

        toolRegistry.set(id, { handler, bindings })
    }

    function registerAll(toolConfigs: Iterable<[ToolId, ToolEntry]>): void {
        for (const [id, entry] of toolConfigs) {
            register(id, entry)
        }
    }

    function setGlobalBindings(bindings: readonly Binding[]): void {
        // 已注入即定稿：重挂载时忽略后到者，避免二次注入中断挂载流程
        if (globalBindings !== null) return

        globalBindings = bindings
    }

    function activeBindings(): ActiveBindings {
        const global = globalBindings ?? []
        const registered = toolRegistry.get(activeToolId.value)
        const subToolName = registered?.handler.subTool() ?? null
        const activeToolBindings = registered?.bindings.get(subToolName ?? TOP_TOOL)
        if (activeToolBindings === undefined) {
            reportMissingBindings(activeToolId.value, subToolName)
            return { global, tool: [] }
        }

        return { global, tool: activeToolBindings }
    }

    function assertBindingConflicts(): void {
        // 缺全局表时静默通过会让「全局 ↔ 工具」这一维完全跳过，故在此拦下
        if (globalBindings === null) {
            throw new Error('[useToolMediator] 全局绑定表尚未注入：冲突校验需要完整集合，须在注入后调用')
        }

        const global = globalBindings
        assertNoOverlapWithin(global, '全局绑定表')

        for (const [id, registered] of toolRegistry) {
            for (const [bindingsKey, bindings] of registered.bindings) {
                const context =
                    bindingsKey === TOP_TOOL
                        ? `工具 "${id}" 的顶层绑定表`
                        : `工具 "${id}" 的子工具 "${bindingsKey}" 绑定表`
                assertNoOverlapWithin(bindings, context)
                assertNoOverlap(bindings, global, `${context} 与全局绑定表`)
            }
        }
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
    
    // ── 内部私有函数 ──

    /**
     * 按当前工具作用域重建 “提示” 呈现器：先释放旧的，再按本工具的表新建。
     *
     * @remarks
     * 捕获当前工具的注册表项，表由提供函数每次按 `subTool()` 读取——
     * 子工具切换后表会变，故不快照一次；查不到子工具表时视为空表。
     */
    function rebuildHintBadge(): void {
        hintBadge?.dispose()
        const registered = toolRegistry.get(activeToolId.value)
        hintBadge = createHintBadge(() => {
            const subToolName = registered?.handler.subTool() ?? null
            return registered?.bindings.get(subToolName ?? TOP_TOOL) ?? []
        })
    }

    const api: ToolMediatorAPI = {
        activeToolId,
        activeHandler,
        defaultHandler,
        register,
        registerAll,
        activate,
        deactivate,
        onConfirmSelection,
        onClearSelection,
        onRightClick,
        setGlobalBindings,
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
