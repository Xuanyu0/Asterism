/**
 * binding_dispatcher 的单元测试：首命中即返回、只查不执行、异步拒绝上报一次、执行后失效一次、
 * 观测原样交给回调。
 */

import { onKey } from './binding_builders'
import { createDispatcher } from './binding_dispatcher'
import { useInputState } from './input_state'

import type { Dispatcher } from './binding_dispatcher'
import type { Binding, DispatchedInput, EventPattern, EventRuntimeData } from './types'

const pressA: EventPattern = { device: 'key', key: 'a', form: 'press', hitKind: 'unknown', modifiers: '' }

const observation: EventRuntimeData = {
    pointer: {
        renderedPosition: { x: 1, y: 2 },
        modelPosition: { x: 3, y: 4 },
        hit: { kind: 'node', id: 'n1' },
        delta: 0,
    },
    key: { key: '', modifiers: '' },
}

function dispatched(pattern: EventPattern = pressA, data: EventRuntimeData = observation): DispatchedInput {
    return { pattern, data }
}

function makeDispatcher(
    bindings: readonly Binding[],
    reportRejection: (reason: unknown) => void = vi.fn(),
): Dispatcher {
    return createDispatcher({ activeBindings: () => bindings, reportRejection })
}

describe('binding_dispatcher', () => {
    let invalidations = 0
    let unsubscribeInvalidation: () => void

    beforeEach(() => {
        invalidations = 0
        unsubscribeInvalidation = useInputState().subscribe(() => {
            invalidations += 1
        })
    })

    afterEach(() => {
        unsubscribeInvalidation()
    })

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

    test('未命中：返回 false，不发失效通知', () => {
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: vi.fn() })])

        expect(dispatcher.dispatch(dispatched({ ...pressA, key: 'b' }))).toBe(false)
        expect(invalidations).toBe(0)
    })

    test('执行后发一次失效通知', () => {
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: vi.fn() })])

        dispatcher.dispatch(dispatched())
        expect(invalidations).toBe(1)
    })

    test('只查：返回首条命中且不调用', () => {
        const run = vi.fn()
        const binding = onKey('a', 'press', { run })
        const dispatcher = makeDispatcher([binding])

        expect(dispatcher.findBinding(pressA)).toBe(binding)
        expect(dispatcher.findBinding({ ...pressA, key: 'b' })).toBeUndefined()
        expect(run).not.toHaveBeenCalled()
    })

    test('分派器把观测原样交给回调', () => {
        const run = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run })])

        dispatcher.dispatch(dispatched())

        expect(run).toHaveBeenCalledTimes(1)
        expect(run).toHaveBeenCalledWith(observation)
    })

    test('同步抛出：走同一上报出口一次，并照常发一次失效通知', () => {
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
        expect(invalidations).toBe(1)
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

    test('同步 run 完成后调用 flash，且不传参数', async () => {
        const flash = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: vi.fn(), ui: { flash } })])

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(flash).toHaveBeenCalledTimes(1)
        expect(flash).toHaveBeenCalledWith()
    })

    test('异步 run 完成后才调用 flash：顺序为 run → flash', async () => {
        const order: string[] = []
        const dispatcher = makeDispatcher([
            onKey('a', 'press', {
                run: async () => {
                    await new Promise((resolve) => setTimeout(resolve, 5))
                    order.push('run')
                },
                ui: {
                    flash: () => {
                        order.push('flash')
                    },
                },
            }),
        ])

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(order).toEqual(['run', 'flash'])
    })

    test('run 同步抛出：不调用 flash', async () => {
        const flash = vi.fn()
        const dispatcher = makeDispatcher(
            [
                onKey('a', 'press', {
                    run: () => {
                        throw new Error('boom')
                    },
                    ui: { flash },
                }),
            ],
            vi.fn(),
        )

        dispatcher.dispatch(dispatched())
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(flash).not.toHaveBeenCalled()
    })

    test('只查不执行：findBinding 不调用 flash', async () => {
        const flash = vi.fn()
        const dispatcher = makeDispatcher([onKey('a', 'press', { run: vi.fn(), ui: { flash } })])

        dispatcher.findBinding(pressA)
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(flash).not.toHaveBeenCalled()
    })
})
