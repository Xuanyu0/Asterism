/**
 * binding_dispatcher 的单元测试：首命中即返回、双来源与作用域、异步拒绝上报一次、
 * 观测原样交给回调、反馈出口触发时机、公开面。
 */

import { onKey } from './binding_builders'
import { createDispatcher } from './binding_dispatcher'

import type { Dispatcher } from './binding_dispatcher'
import type { ActiveBindings, Binding, BindingScope, DispatchedInput, EventPattern, EventRuntimeData } from './types'

const pressA: EventPattern = { device: 'key', key: 'a', form: 'press', hitKind: 'unknown', modifiers: '' }

const observation: EventRuntimeData = {
    pointer: {
        renderedPosition: { x: 1, y: 2 },
        modelPosition: { x: 3, y: 4 },
        hit: { kind: 'node', id: 'n1' },
        wheelDelta: 0,
    },
    key: { key: '', modifiers: '' },
}

function dispatched(pattern: EventPattern = pressA, data: EventRuntimeData = observation): DispatchedInput {
    return { pattern, data }
}

function makeDispatcher(
    global: readonly Binding[],
    reportRejection: (reason: unknown) => void = vi.fn(),
    presentFeedback: (payload: { text: string; durationMs?: number }, scope: BindingScope) => void = vi.fn(),
    tool: readonly Binding[] = [],
): Dispatcher {
    const sources: ActiveBindings = { global, tool }
    return createDispatcher({ activeBindings: () => sources, reportRejection, presentFeedback })
}

function feedbackBinding(run = vi.fn()): Binding {
    return onKey('a', 'press', { run, ui: { feedback: { text: () => '50%', durationMs: 250 } } })
}

describe('binding_dispatcher', () => {
    test('首命中即返回：后续绑定不执行，正常返回不误报', () => {
        const first = vi.fn()
        const second = vi.fn()
        const reportRejection = vi.fn()
        const dispatcher = makeDispatcher(
            [onKey('a', 'press', { run: first }), onKey('a', 'press', { run: second })],
            reportRejection,
        )

        expect(dispatcher.dispatch(dispatched())).toBe(true)
        expect(first).toHaveBeenCalledTimes(1)
        expect(second).not.toHaveBeenCalled()
        expect(reportRejection).not.toHaveBeenCalled()
    })

    test('未命中：返回 false', () => {
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: vi.fn() })])

        expect(dispatcher.dispatch(dispatched({ ...pressA, key: 'b' }))).toBe(false)
    })

    test('分派器把观测原样交给回调', () => {
        const run = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run })])

        dispatcher.dispatch(dispatched())

        expect(run).toHaveBeenCalledTimes(1)
        expect(run).toHaveBeenCalledWith(observation)
    })

    test('同步抛出：走同一上报出口一次', () => {
        const failure = new Error('sync failure')
        const reportRejection = vi.fn()
        const dispatcher = makeDispatcher(
            [
                onKey('a', 'press', {
                    run: () => {
                        throw failure
                    },
                }),
            ],
            reportRejection,
        )

        expect(dispatcher.dispatch(dispatched())).toBe(true)
        expect(reportRejection).toHaveBeenCalledTimes(1)
        expect(reportRejection).toHaveBeenCalledWith(failure)
    })

    test('异步拒绝：交上报出口一次，不调用反馈出口', async () => {
        const failure = new Error('handler failed')
        const reportRejection = vi.fn()
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher(
            [
                onKey('a', 'press', {
                    run: async () => {
                        throw failure
                    },
                    ui: { feedback: { text: () => 'done' } },
                }),
            ],
            reportRejection,
            presentFeedback,
        )

        expect(dispatcher.dispatch(dispatched())).toBe(true)
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(reportRejection).toHaveBeenCalledTimes(1)
        expect(reportRejection).toHaveBeenCalledWith(failure)
        expect(presentFeedback).not.toHaveBeenCalled()
    })

    test('同步 run 成功后调用出口一次，载荷为求值的文本与时长，作用域为 global', async () => {
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher([feedbackBinding()], vi.fn(), presentFeedback)

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(presentFeedback).toHaveBeenCalledTimes(1)
        expect(presentFeedback).toHaveBeenCalledWith({ text: '50%', durationMs: 250 }, 'global')
    })

    test('反馈未声明时长：载荷只带文本，时长留给呈现实现缺省', async () => {
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher(
            [onKey('a', 'press', { run: vi.fn(), ui: { feedback: { text: () => '50%' } } })],
            vi.fn(),
            presentFeedback,
        )

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(presentFeedback).toHaveBeenCalledTimes(1)
        expect(presentFeedback).toHaveBeenCalledWith({ text: '50%', durationMs: undefined }, 'global')
    })

    test('异步 run 完成后才调用出口：顺序为 run → 出口', async () => {
        const order: string[] = []
        const dispatcher = makeDispatcher(
            [
                onKey('a', 'press', {
                    run: async () => {
                        await new Promise((resolve) => setTimeout(resolve, 5))
                        order.push('run')
                    },
                    ui: { feedback: { text: () => 'done' } },
                }),
            ],
            vi.fn(),
            () => {
                order.push('feedback')
            },
        )

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(order).toEqual(['run', 'feedback'])
    })

    test('run 同步抛出：不调用出口', async () => {
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher(
            [
                onKey('a', 'press', {
                    run: () => {
                        throw new Error('boom')
                    },
                    ui: { feedback: { text: () => 'done' } },
                }),
            ],
            vi.fn(),
            presentFeedback,
        )

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(presentFeedback).not.toHaveBeenCalled()
    })

    test('命中绑定未声明反馈：成功也不调用出口', async () => {
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: vi.fn() })], vi.fn(), presentFeedback)

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(presentFeedback).not.toHaveBeenCalled()
    })

    test('命中来源：工具表命中，出口作用域为 tool', async () => {
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher([], vi.fn(), presentFeedback, [feedbackBinding()])

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(presentFeedback).toHaveBeenCalledTimes(1)
        expect(presentFeedback).toHaveBeenCalledWith({ text: '50%', durationMs: 250 }, 'tool')
    })

    test('全局在前、工具在后：两边都命中时取全局绑定，来源为 global', async () => {
        const globalRun = vi.fn()
        const toolRun = vi.fn()
        const presentFeedback = vi.fn()
        const dispatcher = makeDispatcher([feedbackBinding(globalRun)], vi.fn(), presentFeedback, [
            feedbackBinding(toolRun),
        ])

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(globalRun).toHaveBeenCalledTimes(1)
        expect(toolRun).not.toHaveBeenCalled()
        expect(presentFeedback).toHaveBeenCalledWith({ text: '50%', durationMs: 250 }, 'global')
    })

    test('公开面只含 dispatch：只查不执行的入口已收回', () => {
        const run = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run })])

        expect(Object.keys(dispatcher)).toEqual(['dispatch'])
        // 只能经执行入口命中，命中即执行，没有只查不查表的旁路
        expect(dispatcher.dispatch(dispatched())).toBe(true)
        expect(run).toHaveBeenCalledTimes(1)
    })
})
