/**
 * 工具中介者（useToolMediator）的测试。
 *
 * @remarks
 * 用 `createMediator()` 造独立实例，互不依赖执行顺序；`useToolMediator()` 仅在单例用例中使用。
 * 覆盖激活/取消、语义入口、activeBindings 合并子工具组、子工具组缺失报告与全量冲突断言。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { createMediator, useToolMediator } from './mediator'
import { onPointer, onWheel } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import type { Binding } from '@/input/types'
import type { ToolMediatorAPI } from './mediator'
import type { Tool, ToolId } from './types'
import { TOP_TOOL } from './types'

// useDefaultTool 构造时调用 useRenderer；jsdom 无 Cytoscape 容器，拦截为 no-op。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        setOwnerClasses: vi.fn(),
    }),
}))

/** 造一份可控的轻量 handler；默认带一个空的 null 绑定组。 */
function makeHandler(id: ToolId, overrides: Partial<Tool> = {}): Tool {
    let active = false
    return {
        id,
        get isActive() {
            return active
        },
        activate() {
            active = true
        },
        deactivate() {
            active = false
        },
        bindings: new Map<string, readonly Binding[]>([[TOP_TOOL, []]]),
        subTool: () => null,
        cursorClass: null,
        notification: null,
        ...overrides,
    }
}

beforeEach(async () => {
    resetGraphStoreForTests()
    await medium.resetMediumForTests()
    const golden = await createGoldenTestGraphV2()
    await commitGraphs({ upserts: [golden], deletes: [] })
    await useLifecycle().registerAllGraphs()
    const store = useGraphStore()
    await store.loadGraphToView(golden.id)

    useInputState().clearModifiers()
    useInputState().resetHit()
})

describe('useToolMediator 激活/取消', () => {
    let mediator: ToolMediatorAPI

    beforeEach(() => {
        mediator = createMediator()
    })

    test('获取单例：两次调用返回同一实例', () => {
        expect(useToolMediator()).toBe(useToolMediator())
    })

    test('初始化即激活 default（不存在"无工具"状态）', () => {
        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('activate 未注册 id 回退 default（不进入"无工具"状态）', () => {
        mediator.register('add-real-node', makeHandler('add-real-node'))
        mediator.activate('add-real-node')

        mediator.activate('not-registered' as ToolId)

        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('注册 handler 后可激活', () => {
        mediator.register('add-real-node', makeHandler('add-real-node'))
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')
        expect(mediator.activeHandler.value.id).toBe('add-real-node')
    })

    test('激活新工具自动取消旧工具', () => {
        const handlerA = makeHandler('add-real-node')
        const handlerB = makeHandler('fold')
        mediator.register('add-real-node', handlerA)
        mediator.register('fold', handlerB)

        mediator.activate('add-real-node')
        expect(handlerA.isActive).toBe(true)

        mediator.activate('fold')
        expect(handlerA.isActive).toBe(false)
        expect(handlerB.isActive).toBe(true)
    })

    test('deactivate 取消并恢复 default', () => {
        mediator.register('add-real-node', makeHandler('add-real-node'))
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')

        mediator.deactivate()
        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('onRightClick 执行 deactivate 并恢复 default', () => {
        mediator.register('add-real-node', makeHandler('add-real-node'))
        mediator.activate('add-real-node')

        mediator.onRightClick()
        expect(mediator.activeToolId.value).toBe('default')
    })

    test('activate / deactivate 后广播输入状态失效通知', () => {
        let notified = 0
        const unsubscribe = useInputState().subscribe(() => {
            notified += 1
        })

        mediator.register('add-real-node', makeHandler('add-real-node'))
        mediator.activate('add-real-node')
        mediator.deactivate()

        expect(notified).toBe(2)
        unsubscribe()
    })
})

describe('useToolMediator 语义入口', () => {
    let mediator: ToolMediatorAPI

    beforeEach(() => {
        mediator = createMediator()
    })

    test('onConfirmSelection / onClearSelection 转发到工具同名可选方法', () => {
        const confirm = vi.fn()
        const clear = vi.fn()
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                onConfirmSelection: confirm,
                onClearSelection: clear,
            }),
        )
        mediator.activate('add-real-node')

        mediator.onConfirmSelection()
        mediator.onClearSelection()

        expect(confirm).toHaveBeenCalledTimes(1)
        expect(clear).toHaveBeenCalledTimes(1)
    })

    test('转发处兜住 handler 拒绝：经既有 [data-integrity] 通道报告', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                async onConfirmSelection() {
                    throw new Error('handler 事件处理异常')
                },
            }),
        )
        mediator.activate('add-real-node')

        mediator.onConfirmSelection()
        await Promise.resolve()

        expect(errorSpy).toHaveBeenCalledWith(
            expect.stringContaining('[data-integrity]'),
            expect.objectContaining({ message: 'handler 事件处理异常' }),
        )
        errorSpy.mockRestore()
    })
})

describe('useToolMediator activeBindings 与注册期断言', () => {
    test('合并全局表与当前激活子工具组（全局表在前）', () => {
        const mediator = createMediator()
        const globalBinding = onWheel({ run: vi.fn() })
        mediator.setGlobalBindings([globalBinding])

        const toolBinding = onPointer('left', 'click', { hit: 'node', run: vi.fn() })
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                bindings: new Map<string, readonly Binding[]>([[TOP_TOOL, [toolBinding]]]),
            }),
        )
        mediator.activate('add-real-node')

        expect(mediator.activeBindings()).toEqual([globalBinding, toolBinding])
    })

    test('子工具组缺失：走开发者通道报告且不抛错，按空组处理', () => {
        const mediator = createMediator()
        let sub: string | null = null
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                bindings: new Map<string, readonly Binding[]>([[TOP_TOOL, []]]),
                subTool: () => sub,
            }),
        )
        mediator.activate('add-real-node')
        sub = 'vanished'

        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(() => mediator.activeBindings()).not.toThrow()
        expect(mediator.activeBindings()).toEqual([])
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })

    test('subTool() 取值没有对应绑定组时 register 抛错', () => {
        const mediator = createMediator()
        const tool = makeHandler('add-real-node', {
            bindings: new Map<string, readonly Binding[]>([[TOP_TOOL, []]]),
            subTool: () => 'picked',
        })

        expect(() => mediator.register('add-real-node', tool)).toThrow(/没有对应的绑定表/)
    })

    test('缺少顶层工具的绑定表时 register 抛错', () => {
        const mediator = createMediator()
        const tool = makeHandler('add-real-node', {
            bindings: new Map<string, readonly Binding[]>([['picked', []]]),
            subTool: () => 'picked',
        })

        expect(() => mediator.register('add-real-node', tool)).toThrow(/缺少顶层工具的绑定表/)
    })

    test('工具与全局表重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.setGlobalBindings([onWheel({ run: vi.fn() })])
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                bindings: new Map<string, readonly Binding[]>([[TOP_TOOL, [onWheel({ run: vi.fn() })]]]),
            }),
        )

        expect(() => mediator.assertBindingConflicts()).toThrow(/重叠绑定/)
    })

    test('全局表与已注册工具重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                bindings: new Map<string, readonly Binding[]>([[TOP_TOOL, [onWheel({ run: vi.fn() })]]]),
            }),
        )
        mediator.setGlobalBindings([onWheel({ run: vi.fn() })])

        expect(() => mediator.assertBindingConflicts()).toThrow(/重叠绑定/)
    })

    test('同一张表内部重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.setGlobalBindings([onWheel({ run: vi.fn() }), onWheel({ run: vi.fn() })])

        expect(() => mediator.assertBindingConflicts()).toThrow(/内部存在重叠绑定/)
    })

    test('同一绑定组内部重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.register(
            'add-real-node',
            makeHandler('add-real-node', {
                bindings: new Map<string, readonly Binding[]>([
                    [TOP_TOOL, [onWheel({ run: vi.fn() }), onWheel({ run: vi.fn() })]],
                ]),
            }),
        )

        expect(() => mediator.assertBindingConflicts()).toThrow(/内部存在重叠绑定/)
    })
})
