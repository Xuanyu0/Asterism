/**
 * input_wiring 的单元测试：挂载顺序、容器缺失、重复挂载、释放幂等、移动出口与反馈出口接线。
 */

import type { CapturerDependencies } from '@/input/event_capturer'
import type { ActiveBindings, DispatchedInput, Hit, Point } from '@/input/types'

import { onKey } from '@/input/binding_builders'
import { useInputWiring } from './input_wiring'

const mocks = vi.hoisted(() => {
    return {
        order: [] as string[],
        handles: [] as Array<{ detach: ReturnType<typeof vi.fn> }>,
        clearModifiers: vi.fn(),
        resetHit: vi.fn(),
        createFlashFeedback: vi.fn(),
        feedbackInstances: [] as Array<{
            show: ReturnType<typeof vi.fn>
            dispose: ReturnType<typeof vi.fn>
        }>,
        attachEventCapturer: vi.fn(),
        resolveHit: vi.fn(() => ({ kind: 'unknown' }) as Hit),
        activeBindings: vi.fn((): ActiveBindings => ({ global: [], tool: [] })),
        setGlobalBindings: vi.fn(),
        createGlobalBindingsOfCanvas: vi.fn(() => []),
    }
})

vi.mock('@/input/input_state', () => ({
    useInputState: () => ({
        clearModifiers: mocks.clearModifiers,
        resetHit: mocks.resetHit,
    }),
}))

vi.mock('@/input/event_capturer', () => ({
    attachEventCapturer: mocks.attachEventCapturer,
}))

vi.mock('@/feature-tools/ui/binding-ui/feedback/flash_feedback', () => ({
    createFlashFeedback: mocks.createFlashFeedback,
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        resolveHit: mocks.resolveHit,
    }),
}))

vi.mock('@/feature-tools/mediator', () => ({
    useToolMediator: () => ({
        activeBindings: mocks.activeBindings,
        setGlobalBindings: mocks.setGlobalBindings,
    }),
}))

beforeEach(() => {
    mocks.order.length = 0
    mocks.handles.length = 0
    mocks.feedbackInstances.length = 0

    mocks.clearModifiers.mockReset()
    mocks.resetHit.mockReset()
    mocks.createFlashFeedback.mockReset()
    mocks.attachEventCapturer.mockReset()
    mocks.resolveHit.mockReset()
    mocks.activeBindings.mockReset()
    mocks.setGlobalBindings.mockReset()

    mocks.activeBindings.mockReturnValue({ global: [], tool: [] })

    mocks.clearModifiers.mockImplementation(() => mocks.order.push('clear-modifiers'))
    mocks.resetHit.mockImplementation(() => mocks.order.push('reset-hit'))
    mocks.createFlashFeedback.mockImplementation(() => {
        mocks.order.push('create-feedback')
        const instance = {
            show: vi.fn(),
            dispose: vi.fn(() => mocks.order.push('dispose-feedback')),
        }
        mocks.feedbackInstances.push(instance)
        return instance
    })
    mocks.setGlobalBindings.mockImplementation(() => mocks.order.push('set-global-bindings'))

    mocks.attachEventCapturer.mockImplementation((dependencies: CapturerDependencies) => {
        mocks.order.push('attach-capturer')
        const handle = { detach: vi.fn(() => mocks.order.push('detach-capturer')) }
        mocks.handles.push(handle)
        return handle
    })
})

describe('useInputWiring', () => {
    test('mount 顺序：清零输入状态 → 创建反馈实例 → 挂载捕获者', () => {
        createWiring().mount()

        expect(mocks.order).toEqual(['clear-modifiers', 'reset-hit', 'create-feedback', 'attach-capturer'])
    })

    test('容器缺失：报告开发者通道，仍创建反馈实例，不挂载捕获者', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        createWiring({ container: () => null }).mount()

        expect(mocks.attachEventCapturer).not.toHaveBeenCalled()
        expect(error).toHaveBeenCalledWith(expect.stringContaining('[INPUT_REJECTED]'), expect.any(Error))
        // 反馈不依赖容器：容器缺失时仍然创建，由 dispose 销毁
        expect(mocks.createFlashFeedback).toHaveBeenCalledTimes(1)

        error.mockRestore()
    })

    test('重复 mount：先释放旧反馈实例与旧捕获者，只保留一个', () => {
        const wiring = createWiring()

        wiring.mount()
        wiring.mount()

        expect(mocks.createFlashFeedback).toHaveBeenCalledTimes(2)
        expect(mocks.feedbackInstances[0]!.dispose).toHaveBeenCalledTimes(1)
        expect(mocks.feedbackInstances[1]!.dispose).not.toHaveBeenCalled()
        expect(mocks.attachEventCapturer).toHaveBeenCalledTimes(2)
        expect(mocks.handles[0]!.detach).toHaveBeenCalledTimes(1)
        expect(mocks.handles[1]!.detach).not.toHaveBeenCalled()
    })

    test('dispose 幂等：未挂载时安全，二次调用不重复解绑捕获者或销毁反馈', () => {
        const wiring = createWiring()

        expect(() => wiring.dispose()).not.toThrow()

        wiring.mount()
        wiring.dispose()
        wiring.dispose()

        expect(mocks.handles[0]!.detach).toHaveBeenCalledTimes(1)
        expect(mocks.feedbackInstances[0]!.dispose).toHaveBeenCalledTimes(1)
    })

    test('捕获者的命中查询取自渲染层，分派入口走向分派器', () => {
        const wiring = createWiring()

        wiring.mount()

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        const position: Point = { x: 1, y: 2 }
        dependencies.resolveHit(position)
        expect(mocks.resolveHit).toHaveBeenCalledWith(position)

        expect(dependencies.dispatch(dispatched())).toBe(false)
        expect(mocks.activeBindings).toHaveBeenCalled()
        expect(dependencies.toModelPosition(position)).toBe(position)
    })

    test('移动出口原样转给捕获者', () => {
        const onPointerMove = vi.fn()
        createWiring({ onPointerMove }).mount()

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        dependencies.onPointerMove?.({ x: 3, y: 4 })

        expect(onPointerMove).toHaveBeenCalledWith({ x: 3, y: 4 })
    })

    test('dispose 解绑捕获者后销毁反馈实例', () => {
        const wiring = createWiring()

        wiring.mount()
        mocks.order.length = 0
        wiring.dispose()

        expect(mocks.order).toEqual(['detach-capturer', 'dispose-feedback'])
    })

    test('反馈出口指向当前反馈实例的 show', async () => {
        mocks.activeBindings.mockReturnValue({ global: [feedbackBinding()], tool: [] })
        const wiring = createWiring()
        wiring.mount()

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        dependencies.dispatch(dispatched())
        await flushMicrotasks()

        expect(mocks.feedbackInstances[0]!.show).toHaveBeenCalledWith('50%', 250)
    })

    test('反馈出口在实例未创建时安全忽略', async () => {
        mocks.activeBindings.mockReturnValue({ global: [feedbackBinding()], tool: [] })
        const wiring = createWiring()
        wiring.mount()
        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies

        wiring.dispose()

        expect(() => dependencies.dispatch(dispatched())).not.toThrow()
        await flushMicrotasks()
        expect(mocks.feedbackInstances[0]!.show).not.toHaveBeenCalled()
    })

    test('工具作用域反馈被丢弃：命中仍执行，但不交给全局反馈实例', async () => {
        const run = vi.fn()
        mocks.activeBindings.mockReturnValue({ global: [], tool: [feedbackBinding(run)] })
        const wiring = createWiring()
        wiring.mount()

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        dependencies.dispatch(dispatched())
        await flushMicrotasks()

        expect(run).toHaveBeenCalledTimes(1)
        expect(mocks.feedbackInstances[0]!.show).not.toHaveBeenCalled()
    })
})

function createWiring(
    overrides: { container?: () => HTMLElement | null; onPointerMove?: (position: Point) => void } = {},
) {
    return useInputWiring({
        container: overrides.container ?? (() => document.createElement('div')),
        onPointerMove: overrides.onPointerMove ?? vi.fn(),
        toModelPosition: (position) => position,
    })
}

function dispatched(): DispatchedInput {
    return {
        pattern: { device: 'key', key: 'a', form: 'press', hitKind: 'unknown', modifiers: '' },
        data: {
            pointer: {
                renderedPosition: { x: 0, y: 0 },
                modelPosition: { x: 0, y: 0 },
                hit: { kind: 'unknown' },
                wheelDelta: 0,
            },
            key: { key: '', modifiers: '' },
        },
    }
}

function feedbackBinding(run = vi.fn()) {
    return onKey('a', 'press', {
        run,
        ui: { feedback: { text: () => '50%', durationMs: 250 } },
    })
}

function flushMicrotasks(): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, 0))
}
