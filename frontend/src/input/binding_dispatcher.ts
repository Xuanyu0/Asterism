/**
 * 分派：在激活的绑定里取第一条命中并执行。
 *
 * @remarks
 * 没有排序、没有具体度。能同时命中两条的情况在注册期就被拒掉了，所以“先命中先返回”
 * 不产生歧义，顺序不参与决策。
 *
 * 分派器先扫 `global` 再扫 `tool`。
 *
 * 处理函数同步抛出或返回的 Promise 被拒绝时，交由注入的上报出口上报一次。
 */

import type { ActiveBindings, Binding, DispatchedInput, EventPattern } from './types'

import { matches } from './binding_match'

/** 分派器的依赖。 */
export interface DispatcherDependencies {
    /** 此刻激活的绑定。 */
    activeBindings(): ActiveBindings
    /** 处理函数同步抛出或返回的 Promise 被拒绝时的唯一上报出口。 */
    reportRejection(reason: unknown): void
}

/** 分派器的唯一出口。 */
export interface Dispatcher {
    /**
     * 执行一次分派。
     *
     * @param input - 分派载体
     * @returns 是否被某条绑定接住；接住时处理函数已被调用
     */
    dispatch(input: DispatchedInput): boolean
}

/**
 * 创建分派器。
 *
 * @param dependencies - 激活绑定的提供者与拒绝上报出口
 * @returns 执行出口 `dispatch`
 */
export function createDispatcher(dependencies: DispatcherDependencies): Dispatcher {
    function dispatch(input: DispatchedInput): boolean {
        const binding = findMatch(input.pattern)
        if (binding === undefined) return false

        try {
            // 统一成 Promise 再挂 catch：异步拒绝只上报一次
            void Promise.resolve(binding.run(input.data)).catch((reason: unknown) =>
                dependencies.reportRejection(reason),
            )
        } catch (reason) {
            // 同步抛出与异步拒绝走同一个出口
            dependencies.reportRejection(reason)
        }

        return true
    }

    // 先扫 global 再扫 tool：命中即返回
    function findMatch(pattern: EventPattern): Binding | undefined {
        const { global, tool } = dependencies.activeBindings()
        for (const binding of global) {
            if (matches(binding.when, pattern)) return binding
        }
        for (const binding of tool) {
            if (matches(binding.when, pattern)) return binding
        }
        return undefined
    }

    return { dispatch }
}
