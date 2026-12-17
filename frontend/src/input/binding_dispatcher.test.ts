/**
 * binding_dispatcher 的单元测试：首命中即返回、双来源顺序、异步拒绝上报一次、观测原样交给回调、公开面。
 */

import { onKey } from './binding_builders'
import { createDispatcher } from './binding_dispatcher'

import type { Dispatcher } from './binding_dispatcher'
import type { ActiveBindings, Binding, DispatchedInput, EventPattern, EventRuntimeData } from './types'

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
    tool: readonly Binding[] = [],
): Dispatcher {
    const sources: ActiveBindings = { global, tool }
    return createDispatcher({ activeBindings: () => sources, reportRejection })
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

    test('异步拒绝：交上报出口一次', async () => {
        const failure = new Error('handler failed')
        const reportRejection = vi.fn()
        const dispatcher = makeDispatcher(
            [
                onKey('a', 'press', {
                    run: async () => {
                        throw failure
                    },
                }),
            ],
            reportRejection,
        )

        expect(dispatcher.dispatch(dispatched())).toBe(true)
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(reportRejection).toHaveBeenCalledTimes(1)
        expect(reportRejection).toHaveBeenCalledWith(failure)
    })

    test('全局在前、工具在后：两边都命中时取全局绑定', () => {
        const globalRun = vi.fn()
        const toolRun = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: globalRun })], vi.fn(), [
            onKey('a', 'press', { run: toolRun }),
        ])

        expect(dispatcher.dispatch(dispatched())).toBe(true)
        expect(globalRun).toHaveBeenCalledTimes(1)
        expect(toolRun).not.toHaveBeenCalled()
    })

    test('工具表命中：全局未命中时执行工具绑定', () => {
        const toolRun = vi.fn()
        const dispatcher = makeDispatcher([], vi.fn(), [onKey('a', 'press', { run: toolRun })])

        expect(dispatcher.dispatch(dispatched())).toBe(true)
        expect(toolRun).toHaveBeenCalledTimes(1)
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
