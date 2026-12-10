/**
 * 工具中介者（useToolMediator）的测试。
 *
 * @remarks
 * 用 `createMediator()` 造独立实例，互不依赖执行顺序；`useToolMediator()` 仅在单例用例中使用。
 * 覆盖激活/取消、语义入口、注册项与 activeBindings 双来源返回、子工具组缺失报告、全量冲突断言与提示呈现器建销。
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
import type { ToolBindings, ToolEntry, ToolHandler, ToolId } from './types'
import { TOP_TOOL } from './types'

// useDefaultTool 构造时调用 useRenderer；jsdom 无 Cytoscape 容器，拦截为 no-op。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        setOwnerClasses: vi.fn(),
    }),
}))

// 呈现器以假实现替换：既不往 body 挂元素、也不订阅通知，同时记录建销序与提供函数。
const badgeMock = vi.hoisted(() => {
    const order: string[] = []
    const providers: Array<() => readonly unknown[]> = []
    const disposers: Array<ReturnType<typeof vi.fn>> = []
    const createHintBadge = vi.fn((provideBindings: () => readonly unknown[]) => {
        order.push('create')
        providers.push(provideBindings)
        const dispose = vi.fn(() => {
            order.push('dispose')
        })
        disposers.push(dispose)
        return { dispose }
    })
    return { order, providers, disposers, createHintBadge }
})

vi.mock('@/feature-tools/ui/binding-ui/hint/hint_badge', () => ({
    createHintBadge: badgeMock.createHintBadge,
}))

/** 造一份可控的轻量 handler。 */
function makeHandler(id: ToolId, overrides: Partial<ToolHandler> = {}): ToolHandler {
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
        subTool: () => null,
        cursorClass: null,
        notification: null,
        ...overrides,
    }
}

/** 把假 handler 包成注册项；绑定表缺省为空的 “顶层工具” 表。 */
function makeEntry(
    handler: ToolHandler,
    bindings: ToolBindings = new Map<string, readonly Binding[]>([[TOP_TOOL, []]]),
): ToolEntry {
    return { handler: () => handler, bindings: () => bindings }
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

    badgeMock.order.length = 0
    badgeMock.providers.length = 0
    badgeMock.disposers.length = 0
    badgeMock.createHintBadge.mockClear()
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
        mediator.register('add-real-node', makeEntry(makeHandler('add-real-node')))
        mediator.activate('add-real-node')

        mediator.activate('not-registered' as ToolId)

        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('注册注册项后可激活', () => {
        mediator.register('add-real-node', makeEntry(makeHandler('add-real-node')))
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')
        expect(mediator.activeHandler.value.id).toBe('add-real-node')
    })

    test('激活新工具自动取消旧工具', () => {
        const handlerA = makeHandler('add-real-node')
        const handlerB = makeHandler('fold')
        mediator.register('add-real-node', makeEntry(handlerA))
        mediator.register('fold', makeEntry(handlerB))

        mediator.activate('add-real-node')
        expect(handlerA.isActive).toBe(true)

        mediator.activate('fold')
        expect(handlerA.isActive).toBe(false)
        expect(handlerB.isActive).toBe(true)
    })

    test('deactivate 取消并恢复 default', () => {
        mediator.register('add-real-node', makeEntry(makeHandler('add-real-node')))
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')

        mediator.deactivate()
        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('onRightClick 执行 deactivate 并恢复 default', () => {
        mediator.register('add-real-node', makeEntry(makeHandler('add-real-node')))
        mediator.activate('add-real-node')

        mediator.onRightClick()
        expect(mediator.activeToolId.value).toBe('default')
    })
})

describe('useToolMediator 提示呈现器建销', () => {
    test('构造期即为默认工具创建一次提示呈现器', () => {
        createMediator()

        expect(badgeMock.createHintBadge).toHaveBeenCalledTimes(1)
        expect(badgeMock.order).toEqual(['create'])
    })

    test('切换工具：先销毁旧呈现器再按新作用域创建，新建呈现器按新表工作', () => {
        const mediator = createMediator()
        const bindingA = onPointer('left', 'press', { run: vi.fn() })
        mediator.register(
            'add-real-node',
            makeEntry(makeHandler('add-real-node'), new Map<string, readonly Binding[]>([[TOP_TOOL, [bindingA]]])),
        )

        mediator.activate('add-real-node')

        expect(badgeMock.order).toEqual(['create', 'dispose', 'create'])
        expect(badgeMock.disposers[0]).toHaveBeenCalledTimes(1)
        expect(badgeMock.providers.at(-1)!()).toEqual([bindingA])
    })

    test('deactivate：释放旧呈现器后按默认工具重建，不再读新工具的表', () => {
        const mediator = createMediator()
        const bindingA = onPointer('left', 'press', { run: vi.fn() })
        mediator.register(
            'add-real-node',
            makeEntry(makeHandler('add-real-node'), new Map<string, readonly Binding[]>([[TOP_TOOL, [bindingA]]])),
        )
        mediator.activate('add-real-node')

        mediator.deactivate()

        expect(badgeMock.order).toEqual(['create', 'dispose', 'create', 'dispose', 'create'])
        expect(badgeMock.providers.at(-1)!()).not.toContain(bindingA)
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
            makeEntry(
                makeHandler('add-real-node', {
                    onConfirmSelection: confirm,
                    onClearSelection: clear,
                }),
            ),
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
            makeEntry(
                makeHandler('add-real-node', {
                    async onConfirmSelection() {
                        throw new Error('handler 事件处理异常')
                    },
                }),
            ),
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

describe('useToolMediator 注册与 activeBindings', () => {
    test('分双来源返回全局表与当前激活子工具组', () => {
        const mediator = createMediator()
        const globalBinding = onWheel({ run: vi.fn() })
        mediator.setGlobalBindings([globalBinding])

        const toolBinding = onPointer('left', 'click', { hitKind: 'node', run: vi.fn() })
        mediator.register(
            'add-real-node',
            makeEntry(makeHandler('add-real-node'), new Map<string, readonly Binding[]>([[TOP_TOOL, [toolBinding]]])),
        )
        mediator.activate('add-real-node')

        expect(mediator.activeBindings()).toEqual({ global: [globalBinding], tool: [toolBinding] })
    })

    test('子工具组缺失：走开发者通道报告且不抛错，按空组处理', () => {
        const mediator = createMediator()
        let sub: string | null = null
        mediator.register(
            'add-real-node',
            makeEntry(
                makeHandler('add-real-node', { subTool: () => sub }),
                new Map<string, readonly Binding[]>([[TOP_TOOL, []]]),
            ),
        )
        mediator.activate('add-real-node')
        sub = 'vanished'

        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(() => mediator.activeBindings()).not.toThrow()
        expect(mediator.activeBindings()).toEqual({ global: [], tool: [] })
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })

    test('子工具组缺失时回退全局表', () => {
        const mediator = createMediator()
        const globalBinding = onWheel({ run: vi.fn() })
        mediator.setGlobalBindings([globalBinding])

        let sub: string | null = null
        mediator.register(
            'add-real-node',
            makeEntry(
                makeHandler('add-real-node', { subTool: () => sub }),
                new Map<string, readonly Binding[]>([[TOP_TOOL, []]]),
            ),
        )
        mediator.activate('add-real-node')
        sub = 'vanished'

        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(mediator.activeBindings()).toEqual({ global: [globalBinding], tool: [] })
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })

    test('subTool() 取值没有对应绑定组时 register 抛错', () => {
        const mediator = createMediator()
        const tool = makeHandler('add-real-node', { subTool: () => 'picked' })
        const entry = makeEntry(tool, new Map<string, readonly Binding[]>([[TOP_TOOL, []]]))

        expect(() => mediator.register('add-real-node', entry)).toThrow(/没有对应的绑定表/)
    })

    test('缺少顶层工具的绑定表时 register 抛错', () => {
        const mediator = createMediator()
        const tool = makeHandler('add-real-node', { subTool: () => 'picked' })
        const entry = makeEntry(tool, new Map<string, readonly Binding[]>([['picked', []]]))

        expect(() => mediator.register('add-real-node', entry)).toThrow(/缺少顶层工具的绑定表/)
    })

    test('重复 id 注册抛错', () => {
        const mediator = createMediator()
        mediator.register('add-real-node', makeEntry(makeHandler('add-real-node')))

        expect(() => mediator.register('add-real-node', makeEntry(makeHandler('add-real-node')))).toThrow(/已注册/)
    })

    test('registerAll 逐条注册；重复 id 在对应那一条抛错', () => {
        const mediator = createMediator()
        const handlerA = makeHandler('add-real-node')
        mediator.registerAll([
            ['add-real-node', makeEntry(handlerA)],
            ['fold', makeEntry(makeHandler('fold'))],
        ])

        mediator.activate('fold')
        expect(mediator.activeToolId.value).toBe('fold')
        expect(mediator.activeHandler.value.id).toBe('fold')

        expect(() => mediator.registerAll([['add-real-node', makeEntry(makeHandler('add-real-node'))]])).toThrow(
            /已注册/,
        )
    })
})

describe('useToolMediator 全量冲突断言', () => {
    test('工具与全局表重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.setGlobalBindings([onWheel({ run: vi.fn() })])
        mediator.register(
            'add-real-node',
            makeEntry(
                makeHandler('add-real-node'),
                new Map<string, readonly Binding[]>([[TOP_TOOL, [onWheel({ run: vi.fn() })]]]),
            ),
        )

        expect(() => mediator.assertBindingConflicts()).toThrow(/重叠绑定/)
    })

    test('全局表与已注册工具重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.register(
            'add-real-node',
            makeEntry(
                makeHandler('add-real-node'),
                new Map<string, readonly Binding[]>([[TOP_TOOL, [onWheel({ run: vi.fn() })]]]),
            ),
        )
        mediator.setGlobalBindings([onWheel({ run: vi.fn() })])

        expect(() => mediator.assertBindingConflicts()).toThrow(/重叠绑定/)
    })

    test('同一张表内部重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.setGlobalBindings([onWheel({ run: vi.fn() }), onWheel({ run: vi.fn() })])

        expect(() => mediator.assertBindingConflicts()).toThrow(/内部存在重叠绑定/)
    })

    test('全局表未注入时全量校验抛错', () => {
        const mediator = createMediator()

        expect(() => mediator.assertBindingConflicts()).toThrow(/全局绑定表尚未注入/)
    })

    test('同一绑定组内部重叠时全量校验抛错', () => {
        const mediator = createMediator()
        mediator.setGlobalBindings([])
        mediator.register(
            'add-real-node',
            makeEntry(
                makeHandler('add-real-node'),
                new Map<string, readonly Binding[]>([
                    [TOP_TOOL, [onWheel({ run: vi.fn() }), onWheel({ run: vi.fn() })]],
                ]),
            ),
        )

        expect(() => mediator.assertBindingConflicts()).toThrow(/内部存在重叠绑定/)
    })
})
