/**
 * 全局绑定表的注入语义：一次性定稿、已注入判定与激活绑定查询。
 *
 * @remarks
 * 独占独立文件而不复用 `mediator.test.ts`：`useToolMediator()` 的单例一经注入便不可复位，
 * 故每个用例用 `createMediator()` 造一份独立实例，互不依赖执行顺序。
 * `activeBindings()` 分双来源返回 `global` / `tool`，故断言按字段取值。
 */

import { onWheel } from '@/input/binding_builders'
import { createMediator } from './mediator'

// useDefaultTool 构造时调用 useRenderer；jsdom 无 Cytoscape 容器，拦截为 no-op。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ setOwnerClasses: vi.fn() }),
}))

// 呈现器以假实现替换：本文件的用例只关心注入与查询，不往 body 挂元素、不订阅通知。
vi.mock('@/feature-tools/ui/binding-ui/hint/hint_badge', () => ({
    createHintBadge: () => ({ dispose: vi.fn() }),
}))

test('注入前 global 为空；注入后 global 为全局表、tool 不变', () => {
    const mediator = createMediator()
    const defaultBindings = mediator.activeBindings()
    expect(defaultBindings.global).toEqual([])
    expect(defaultBindings.tool.length).toBeGreaterThan(0)

    const bindings = [onWheel({ run: vi.fn() })]
    mediator.setGlobalBindings(bindings)

    expect(mediator.activeBindings().global).toEqual(bindings)
    expect(mediator.activeBindings().tool).toEqual(defaultBindings.tool)
})

test('重复注入被忽略：首张表保持生效（重挂载幂等）', () => {
    const mediator = createMediator()
    const bindings = [onWheel({ run: vi.fn() })]
    mediator.setGlobalBindings(bindings)

    expect(() => mediator.setGlobalBindings([])).not.toThrow()
    expect(mediator.activeBindings().global).toEqual(bindings)
})
