/**
 * tests/mediator.test.ts
 *
 * 功能：
 *     工具中介者（useToolMediator）的集成测试。
 *     覆盖单例、注册/激活、互斥取消、事件转发、右键取消。
 *
 * 规则：
 *     1. 使用金牌图作为测试数据。
 *     2. 每个测试独立环境（beforeEach 重置 store 单例和持久化介质）。
 *     3. 中介者模块级单例在同一文件测试间共享，各测试通过重新注册 handler 隔离。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { useToolMediator } from './mediator'
import { useAddNodeTool } from './toolbar/add_node'
import { useFoldTool } from './toolbar/fold'

import type { ToolMediatorAPI } from './mediator'
import type { ToolHandler, ToolId } from './types'

// ── Mock useRenderer ──
// useAddNodeTool 构造时调用 useRenderer（实时预览接线）；jsdom 无 Cytoscape 容器，
// 需拦截为 no-op 以保持纯 handler 状态机测试。

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: vi.fn(),
        addNodeClass: vi.fn(),
        removeNodeClass: vi.fn(),
        clearAllPreviews: vi.fn(),
        trackCursor: () => ({ stop: vi.fn() }),
    }),
}))

beforeEach(async () => {
    resetGraphStoreForTests()
    await medium.resetMediumForTests()
    const golden = await createGoldenTestGraphV2()
    await commitGraphs({ upserts: [golden], deletes: [] })
    // loadGraphToView 不再负责注册——先全量注册所有持久化图
    await useLifecycle().registerAllGraphs()
    const store = useGraphStore()
    await store.loadGraphToView(golden.id)
    // 用 mock 替换自动注册的 default 工具（测试需要可控的 isActive 状态）
    const mediator = useToolMediator()
    let mockDefaultActive = false
    const mockDefault: ToolHandler = {
        id: 'default',
        get isActive() {
            return mockDefaultActive
        },
        activate() {
            mockDefaultActive = true
        },
        deactivate() {
            mockDefaultActive = false
        },
        cursorClass: null,
        notification: null,
    }
    mediator.register('default', mockDefault)
})

describe('useToolMediator', () => {
    let mediator: ToolMediatorAPI

    beforeEach(async () => {
        mediator = useToolMediator()
    })

    test('获取单例：两次调用返回同一实例', async () => {
        const m1 = useToolMediator()
        const m2 = useToolMediator()
        expect(m1).toBe(m2)
    })

    test('初始化即激活 default（不存在"无工具"状态）', async () => {
        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('activate 未注册 id 回退 default（不进入"无工具"状态）', async () => {
        mediator.register('add-real-node', useAddNodeTool('real'))
        mediator.activate('add-real-node')

        mediator.activate('not-registered' as ToolId)

        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('注册 handler 后可激活', async () => {
        const handler = useAddNodeTool('real')
        mediator.register('add-real-node', handler)
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')
        expect(mediator.activeHandler.value.id).toBe('add-real-node')
    })

    test('激活新工具自动取消旧工具', async () => {
        const handlerA = useAddNodeTool('real')
        const handlerB = useFoldTool()
        mediator.register('add-real-node', handlerA)
        mediator.register('fold', handlerB)

        mediator.activate('add-real-node')
        expect(handlerA.isActive).toBe(true)

        mediator.activate('fold')
        expect(handlerA.isActive).toBe(false)
        expect(handlerB.isActive).toBe(true)
    })

    test('deactivate 取消并恢复 default', async () => {
        const handler = useAddNodeTool('real')
        mediator.register('add-real-node', handler)
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')

        mediator.deactivate()
        // deactivate() 自动恢复 default 工具
        expect(mediator.activeToolId.value).toBe('default')
        expect(mediator.activeHandler.value.id).toBe('default')
    })

    test('事件转发到 activeHandler', async () => {
        let canvasCalled = false
        let capturedPos = { x: 0, y: 0 }

        let handlerActive = false
        const handler: ToolHandler = {
            id: 'add-real-node',
            get isActive() {
                return handlerActive
            },
            activate() {
                handlerActive = true
            },
            deactivate() {
                handlerActive = false
            },
            onCanvasClick(pos: { x: number; y: number }) {
                canvasCalled = true
                capturedPos = pos
            },
            cursorClass: null,
            notification: null,
        }
        mediator.register('add-real-node', handler)
        mediator.activate('add-real-node')
        mediator.onCanvasClick({ x: 150, y: 250 })
        expect(canvasCalled).toBe(true)
        expect(capturedPos).toEqual({ x: 150, y: 250 })
    })

    test('onRightClick 执行 deactivate 并恢复 default', async () => {
        const handler = useAddNodeTool('real')
        mediator.register('add-real-node', handler)
        mediator.activate('add-real-node')
        expect(mediator.activeToolId.value).toBe('add-real-node')

        mediator.onRightClick()
        // 右键始终触发 deactivate，恢复 default
        expect(mediator.activeToolId.value).toBe('default')
    })

    test('转发处兜住 handler 拒绝：经既有 [data-integrity] 通道报告', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

        let handlerActive = false
        const handler: ToolHandler = {
            id: 'add-real-node',
            get isActive() {
                return handlerActive
            },
            activate() {
                handlerActive = true
            },
            deactivate() {
                handlerActive = false
            },
            async onCanvasClick() {
                throw new Error('handler 事件处理异常')
            },
            cursorClass: null,
            notification: null,
        }
        mediator.register('add-real-node', handler)
        mediator.activate('add-real-node')

        // 转发为 fire-and-forget：调用返回 void，拒绝在下一微任务被捕获并报告
        mediator.onCanvasClick({ x: 1, y: 2 })
        await Promise.resolve()

        expect(errorSpy).toHaveBeenCalledWith(
            expect.stringContaining('[data-integrity]'),
            expect.objectContaining({ message: 'handler 事件处理异常' }),
        )
        errorSpy.mockRestore()
    })
})
