/**
 * 分派：在激活的绑定里取第一条命中，执行或只查。
 *
 * @remarks
 * 没有排序、没有具体度。能同时命中两条的情况在注册期就被拒掉了，所以“先命中先返回”
 * 不产生歧义——顺序不参与决策。
 *
 * 子工具查不到绑定组不在本模块：那属于提供 `activeBindings` 的一方。
 *
 * 反馈只在执行成功后触发：`run` 完成才调用 `ui.flash`，拒绝与只查都不触碰它。
 * 执行入口接收分派载体，查表只取其中的条件侧；`run` 只取观测侧，两者互不看见。
 */

import type { Binding, DispatchedInput, EventPattern } from './types'

import { matches } from './binding_match'
import { useInputState } from './input_state'

/** 分派器的依赖。 */
export interface DispatcherDependencies {
    /** 此刻激活的绑定：全局表 + 当前子工具的绑定。 */
    activeBindings(): readonly Binding[]
    /** 处理函数同步抛出或返回的 Promise 被拒绝时的唯一上报出口。 */
    reportRejection(reason: unknown): void
}

/** 分派器的两个出口。 */
export interface Dispatcher {
    /**
     * 执行一次分派。
     *
     * @param input - 分派载体：条件侧用于查表，观测侧原样交给处理函数
     * @returns 是否被某条绑定接住；接住时处理函数已被调用，并已发一次失效通知
     */
    dispatch(input: DispatchedInput): boolean
    /**
     * 只查表不执行，供徽标等 UI 提示信息读取。
     *
     * @param pattern - 真值侧的声明
     * @returns 第一条命中的绑定；没有命中时为 undefined
     */
    findBinding(pattern: EventPattern): Binding | undefined
}

/**
 * 创建分派器。
 *
 * @param dependencies - 激活绑定的提供者、拒绝与反馈两个上报出口
 * @returns 两个出口：`dispatch` 执行，`findBinding` 只查
 */
export function createDispatcher(dependencies: DispatcherDependencies): Dispatcher {
    const inputState = useInputState()

    function dispatch(input: DispatchedInput): boolean {
        const binding = findBinding(input.pattern)
        if (binding === undefined) return false

        try {
            // 统一成 Promise 再挂 then / catch：执行成功后触发反馈，拒绝只上报一次
            void Promise.resolve(binding.run(input.data))
                .then(() => {
                    binding.ui?.flash?.()
                })
                .catch((reason: unknown) => dependencies.reportRejection(reason))
        } catch (reason) {
            // 同步抛出与异步拒绝走同一个出口
            dependencies.reportRejection(reason)
        } finally {
            // 处理函数可能切换了子工具，让订阅者重新查表——每次执行恰好一次
            inputState.notify()
        }

        return true
    }

    function findBinding(pattern: EventPattern): Binding | undefined {
        for (const binding of dependencies.activeBindings()) {
            if (matches(binding.when, pattern)) return binding
        }

        return undefined
    }

    return { dispatch, findBinding }
}
