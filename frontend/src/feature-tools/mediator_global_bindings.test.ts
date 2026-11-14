/**
 * 全局绑定表的注入语义：一次性定稿、已注入判定与激活绑定查询。
 *
 * @remarks
 * 独占独立文件而不复用 `mediator.test.ts`：`useToolMediator()` 的单例一经注入便不可复位，
 * 故每个用例用 `createMediator()` 造一份独立实例，互不依赖执行顺序。
 * `activeBindings()` 现返回全局表加当前子工具组，故断言按段取全局表。
 */

import { onWheel } from '@/input/binding_builders'
import { createMediator } from './mediator'

// useDefaultTool 构造时调用 useRenderer；jsdom 无 Cytoscape 容器，拦截为 no-op。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ setOwnerClasses: vi.fn() }),
}))

test('注入前 hasGlobalBindings 为假、activeBindings 仅含默认工具表；注入后首段为全局表', () => {
    const mediator = createMediator()
    expect(mediator.hasGlobalBindings()).toBe(false)
    const defaultBindings = mediator.activeBindings()
    expect(defaultBindings.length).toBeGreaterThan(0)

    const bindings = [onWheel({ run: vi.fn() })]
    mediator.setGlobalBindings(bindings)

    expect(mediator.hasGlobalBindings()).toBe(true)
    expect(mediator.activeBindings().slice(0, bindings.length)).toEqual(bindings)
    expect(mediator.activeBindings().slice(bindings.length)).toEqual(defaultBindings)
})

test('重复注入抛错，首张表保持生效', () => {
    const mediator = createMediator()
    const bindings = [onWheel({ run: vi.fn() })]
    mediator.setGlobalBindings(bindings)

    expect(() => mediator.setGlobalBindings([])).toThrow(/只能注入一次/)
    expect(mediator.activeBindings().slice(0, bindings.length)).toEqual(bindings)
    expect(mediator.hasGlobalBindings()).toBe(true)
})
