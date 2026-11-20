/**
 * 分派：在激活的绑定里取第一条命中并执行。
 *
 * @remarks
 * 没有排序、没有具体度。能同时命中两条的情况在注册期就被拒掉了，所以“先命中先返回”
 * 不产生歧义——顺序不参与决策。
 *
 * 激活绑定按 `global` / `tool` 双来源提供；分派器先扫 `global` 再扫 `tool`，
 * 记住命中来源，并只把作用域枚举值随反馈交给出口。
 *
 * 子工具查不到绑定组不在本模块：那属于提供 `activeBindings` 的一方。
 *
 * 反馈只在执行成功后投递：`run` 完成且绑定声明了反馈，才求值文本并把载荷交给注入出口一次；
 * 同步抛出与异步拒绝都不触碰它。
 * 执行入口接收分派载体，查表只取其中的条件侧；`run` 只取观测侧，两者互不看见。
 */

import type { ActiveBindings, Binding, BindingScope, DispatchedInput, EventPattern } from './types'

import { matches } from './binding_match'

/** 分派器的依赖。 */
export interface DispatcherDependencies {
    /** 此刻激活的绑定：全局表与激活工具表两个来源。 */
    activeBindings(): ActiveBindings
    /** 处理函数同步抛出或返回的 Promise 被拒绝时的唯一上报出口。 */
    reportRejection(reason: unknown): void
    /** 反馈出口：执行成功后接收一条待呈现的载荷与它的命中作用域。 */
    presentFeedback(payload: { text: string; durationMs?: number }, scope: BindingScope): void
}

/** 分派器的唯一出口。 */
export interface Dispatcher {
    /**
     * 执行一次分派。
     *
     * @param input - 分派载体：条件侧用于查表，观测侧原样交给处理函数
     * @returns 是否被某条绑定接住；接住时处理函数已被调用
     */
    dispatch(input: DispatchedInput): boolean
}

/** 一次查表的结果：命中的绑定与它来自的作用域。 */
interface BindingMatch {
    binding: Binding
    scope: BindingScope
}

/**
 * 创建分派器。
 *
 * @param dependencies - 激活绑定的提供者、拒绝与反馈两个上报出口
 * @returns 执行出口 `dispatch`
 */
export function createDispatcher(dependencies: DispatcherDependencies): Dispatcher {
    function dispatch(input: DispatchedInput): boolean {
        const found = findMatch(input.pattern)
        if (found === undefined) return false

        const { binding, scope } = found
        try {
            // 统一成 Promise 再挂 then / catch：执行成功后投递反馈，拒绝只上报一次
            void Promise.resolve(binding.run(input.data))
                .then(() => {
                    const feedback = binding.ui?.feedback
                    if (feedback === undefined) return
                    dependencies.presentFeedback({ text: feedback.text(), durationMs: feedback.durationMs }, scope)
                })
                .catch((reason: unknown) => dependencies.reportRejection(reason))
        } catch (reason) {
            // 同步抛出与异步拒绝走同一个出口
            dependencies.reportRejection(reason)
        }

        return true
    }

    // 先扫 global 再扫 tool：命中即返回，来源随结果一并记下
    function findMatch(pattern: EventPattern): BindingMatch | undefined {
        const { global, tool } = dependencies.activeBindings()
        for (const binding of global) {
            if (matches(binding.when, pattern)) return { binding, scope: 'global' }
        }
        for (const binding of tool) {
            if (matches(binding.when, pattern)) return { binding, scope: 'tool' }
        }
        return undefined
    }

    return { dispatch }
}
