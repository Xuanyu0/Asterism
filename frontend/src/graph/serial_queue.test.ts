/**
 * serial_queue.test.ts
 *
 * 功能：
 *     serial_queue（通用 in-flight 串行队列）的单元测试。覆盖串行性、失败隔离与测试复位，
 *     即该模块对外承诺的三条关键语义。
 *
 * 规则：
 *     1. 用例经可控 deferred 卡住第一个任务，观察第二个任务是否在它结束前开始——串行性必须
 *        显式可见，不依赖时序巧合。
 *     2. 队列经 useSerialQueue 取模块级单例，用例间经 resetSerialQueueForTests 隔离；每个用例结束
 *        须保证无在飞任务，否则残留的出队循环会跨用例推进。
 */

import { resetSerialQueueForTests, useSerialQueue } from '@/graph/serial_queue'

describe('serial_queue', () => {
    beforeEach(() => {
        resetSerialQueueForTests()
    })

    test('串行性：前一个任务未结束前，后一个任务不开始', async () => {
        const queue = useSerialQueue()
        const events: string[] = []
        let releaseFirst!: () => void
        const firstGate = new Promise<void>((resolve) => {
            releaseFirst = resolve
        })

        const first = queue.runExclusive(async () => {
            events.push('first-start')
            await firstGate
            events.push('first-end')
        })
        const second = queue.runExclusive(async () => {
            events.push('second-start')
        })

        // 冲刷微任务：first 已开始并卡在 gate，second 仍应在队列中等待
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(events).toEqual(['first-start'])

        releaseFirst()
        await Promise.all([first, second])
        expect(events).toEqual(['first-start', 'first-end', 'second-start'])
    })

    test('失败隔离：前一个任务拒绝后，后一个任务仍执行', async () => {
        const queue = useSerialQueue()
        const events: string[] = []
        const failure = new Error('task-1-failed')

        const first = queue.runExclusive(async () => {
            events.push('first-start')
            throw failure
        })
        const second = queue.runExclusive(async () => {
            events.push('second-start')
        })

        await expect(first).rejects.toBe(failure)
        await expect(second).resolves.toBeUndefined()
        // first 的拒绝没有中断出队循环：second 照常执行
        expect(events).toEqual(['first-start', 'second-start'])
    })

    test('resetSerialQueueForTests：清空在飞队列的待执行任务，新队列立即可用', async () => {
        const queue = useSerialQueue()
        const events: string[] = []
        let releaseBlocker!: () => void
        const blockerGate = new Promise<void>((resolve) => {
            releaseBlocker = resolve
        })

        // 占住旧队列：第一个任务在飞（停在 gate），出队循环被它卡住
        const blocker = queue.runExclusive(async () => {
            events.push('blocker-start')
            await blockerGate
        })

        // 待测任务：已入队、但尚未被出队（前一个任务仍占着队列）
        void queue.runExclusive(async () => {
            events.push('residual')
        })

        resetSerialQueueForTests()

        // 复位后取到全新队列：新任务立即进入新的出队循环并执行
        await useSerialQueue().runExclusive(async () => {
            events.push('after-reset')
        })

        releaseBlocker()
        await blocker
        // 冲刷微任务：给旧出队循环在 blocker 结束后继续推进的机会（若残留任务未被清掉，此处会执行它）
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(events).toEqual(['blocker-start', 'after-reset'])
    })
})
