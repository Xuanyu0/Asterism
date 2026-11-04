/**
 * 全局绑定表的注入语义：一次性定稿、已注入判定与激活绑定查询。
 *
 * @remarks
 * 独占独立文件而不复用 `mediator.test.ts`：`useToolMediator()` 的单例一经注入便不可复位，
 * 故每个用例用 `createMediator()` 造一份独立实例，互不依赖执行顺序。
 */

import { onWheel } from '@/input/binding_builders'
import { createMediator } from './mediator'

test('注入前 hasGlobalBindings 为假、activeBindings 为空；注入后为真且返回同一张表', () => {
    const mediator = createMediator()
    expect(mediator.hasGlobalBindings()).toBe(false)
    expect(mediator.activeBindings()).toEqual([])

    const bindings = [onWheel({ run: vi.fn() })]
    mediator.setGlobalBindings(bindings)

    expect(mediator.hasGlobalBindings()).toBe(true)
    expect(mediator.activeBindings()).toBe(bindings)
})

test('重复注入抛错，首张表保持生效', () => {
    const mediator = createMediator()
    const bindings = [onWheel({ run: vi.fn() })]
    mediator.setGlobalBindings(bindings)

    expect(() => mediator.setGlobalBindings([])).toThrow(/只能注入一次/)
    expect(mediator.activeBindings()).toBe(bindings)
    expect(mediator.hasGlobalBindings()).toBe(true)
})
