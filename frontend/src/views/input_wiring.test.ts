/**
 * input_wiring 的单元测试：挂载顺序、容器缺失、重复挂载、释放幂等、全局表注入与相机接线。
 */

import type { CapturerDependencies } from '@/input/event_capturer'
import type { HitProbe, InputEvent, Point } from '@/input/types'

import { useInputWiring } from './input_wiring'

const mocks = vi.hoisted(() => {
    return {
        order: [] as string[],
        handles: [] as Array<{ detach: ReturnType<typeof vi.fn> }>,
        clearModifiers: vi.fn(),
        resetHit: vi.fn(),
        notify: vi.fn(),
        attachFlashFeedback: vi.fn(),
        detachFlashFeedback: vi.fn(),
        attachEventCapturer: vi.fn(),
        resolveHit: vi.fn(() => ({ hit: 'none' }) as HitProbe),
        activeBindings: vi.fn(() => []),
        hasGlobalBindings: vi.fn(() => false),
        setGlobalBindings: vi.fn(),
        createGlobalBindingsOfCanvas: vi.fn(() => []),
        createViewport: vi.fn(),
        followPan: vi.fn(),
        beginPan: vi.fn(),
        endPan: vi.fn(),
    }
})

vi.mock('@/input/input_state', () => ({
    useInputState: () => ({
        clearModifiers: mocks.clearModifiers,
        resetHit: mocks.resetHit,
        notify: mocks.notify,
    }),
}))

vi.mock('@/input/event_capturer', () => ({
    attachEventCapturer: mocks.attachEventCapturer,
}))

vi.mock('@/feature-tools/ui-feedback/flash_feedback', () => ({
    attachFlashFeedback: mocks.attachFlashFeedback,
    detachFlashFeedback: mocks.detachFlashFeedback,
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        resolveHit: mocks.resolveHit,
    }),
}))

vi.mock('@/feature-tools/mediator', () => ({
    useToolMediator: () => ({
        activeBindings: mocks.activeBindings,
        hasGlobalBindings: mocks.hasGlobalBindings,
        setGlobalBindings: mocks.setGlobalBindings,
    }),
}))

vi.mock('@/feature-tools/capabilities/viewport', () => ({
    createViewport: mocks.createViewport,
}))

vi.mock('@/feature-tools/global_bindings_of_canvas', () => ({
    createGlobalBindingsOfCanvas: mocks.createGlobalBindingsOfCanvas,
}))

/** 相机能力的假实例：只记录两个被接线的出口。 */
const fakeViewport = {
    getZoom: () => 1,
    beginPan: mocks.beginPan,
    followPan: mocks.followPan,
    endPan: mocks.endPan,
    zoomByDelta: vi.fn(),
}

beforeEach(() => {
    mocks.order.length = 0
    mocks.handles.length = 0

    mocks.clearModifiers.mockReset()
    mocks.resetHit.mockReset()
    mocks.notify.mockReset()
    mocks.attachFlashFeedback.mockReset()
    mocks.detachFlashFeedback.mockReset()
    mocks.attachEventCapturer.mockReset()
    mocks.resolveHit.mockReset()
    mocks.activeBindings.mockReset()
    mocks.hasGlobalBindings.mockReset()
    mocks.setGlobalBindings.mockReset()
    mocks.createGlobalBindingsOfCanvas.mockReset()
    mocks.createViewport.mockReset()
    mocks.followPan.mockReset()

    mocks.activeBindings.mockReturnValue([])
    mocks.hasGlobalBindings.mockReturnValue(false)
    mocks.createGlobalBindingsOfCanvas.mockReturnValue([])
    mocks.createViewport.mockReturnValue(fakeViewport)

    mocks.clearModifiers.mockImplementation(() => mocks.order.push('clear-modifiers'))
    mocks.resetHit.mockImplementation(() => mocks.order.push('reset-hit'))
    mocks.attachFlashFeedback.mockImplementation(() => mocks.order.push('attach-feedback'))
    mocks.detachFlashFeedback.mockImplementation(() => mocks.order.push('detach-feedback'))
    mocks.setGlobalBindings.mockImplementation(() => mocks.order.push('set-global-bindings'))

    mocks.attachEventCapturer.mockImplementation((dependencies: CapturerDependencies) => {
        mocks.order.push('attach-capturer')
        const handle = { detach: vi.fn(() => mocks.order.push('detach-capturer')) }
        mocks.handles.push(handle)
        return handle
    })
})

describe('useInputWiring', () => {
    test('mount 顺序：清零输入状态 → 注册反馈 → 注入全局表 → 挂载捕获者', () => {
        createWiring().mount()

        expect(mocks.order).toEqual([
            'clear-modifiers',
            'reset-hit',
            'attach-feedback',
            'set-global-bindings',
            'attach-capturer',
        ])
    })

    test('容器缺失：报告开发者通道，仍注册反馈、仍注入全局表，不挂载捕获者', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        createWiring({ container: () => null }).mount()

        expect(mocks.attachEventCapturer).not.toHaveBeenCalled()
        expect(error).toHaveBeenCalledWith(expect.stringContaining('[INPUT_REJECTED]'), expect.any(Error))
        // 反馈与全局表都不依赖容器：容器缺失时仍然成立，由 dispose 注销反馈
        expect(mocks.attachFlashFeedback).toHaveBeenCalledTimes(1)
        expect(mocks.setGlobalBindings).toHaveBeenCalledTimes(1)

        error.mockRestore()
    })

    test('全局表只注入一次：已注入时重复挂载不再注入', () => {
        mocks.hasGlobalBindings.mockReturnValue(true)
        const wiring = createWiring()

        wiring.mount()
        wiring.mount()

        expect(mocks.setGlobalBindings).not.toHaveBeenCalled()
    })

    test('重复 mount：先释放旧捕获者，只保留一个', () => {
        const wiring = createWiring()

        wiring.mount()
        wiring.mount()

        expect(mocks.attachEventCapturer).toHaveBeenCalledTimes(2)
        expect(mocks.handles[0]!.detach).toHaveBeenCalledTimes(1)
        expect(mocks.handles[1]!.detach).not.toHaveBeenCalled()
    })

    test('dispose 幂等：未挂载时安全，二次调用不重复解绑捕获者', () => {
        const wiring = createWiring()

        expect(() => wiring.dispose()).not.toThrow()

        wiring.mount()
        wiring.dispose()
        wiring.dispose()

        expect(mocks.handles[0]!.detach).toHaveBeenCalledTimes(1)
    })

    test('捕获者的命中查询取自渲染层，分派入口走向分派器', () => {
        const wiring = createWiring()

        wiring.mount()

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        const position: Point = { x: 1, y: 2 }
        dependencies.resolveHit(position)
        expect(mocks.resolveHit).toHaveBeenCalledWith(position)

        const event: InputEvent = { device: 'key', key: 'a', form: 'press', hit: '*', modifiers: '' }
        expect(dependencies.dispatch(event)).toBe(false)
        expect(mocks.activeBindings).toHaveBeenCalled()
    })

    test('相机能力与全局表共用同一实例，移动出口接到相机跟手', () => {
        createWiring().mount()

        // 全局表拿到的是本模块创建的相机实例
        expect(mocks.createGlobalBindingsOfCanvas).toHaveBeenCalledWith({ viewport: fakeViewport })

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        dependencies.onPointerMove?.({ x: 3, y: 4 })

        expect(mocks.followPan).toHaveBeenCalledWith({ x: 3, y: 4 })
    })

    test('dispose 解绑捕获者后注销反馈', () => {
        const wiring = createWiring()

        wiring.mount()
        mocks.order.length = 0
        wiring.dispose()

        expect(mocks.order).toEqual(['detach-capturer', 'detach-feedback'])
    })
})

function createWiring(overrides: { container?: () => HTMLElement | null } = {}) {
    return useInputWiring({
        container: overrides.container ?? (() => document.createElement('div')),
    })
}
