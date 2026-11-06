/**
 * input_wiring 的单元测试：挂载顺序、容器缺失、重复挂载与释放幂等。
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

beforeEach(() => {
    mocks.order.length = 0
    mocks.handles.length = 0

    mocks.clearModifiers.mockReset()
    mocks.resetHit.mockReset()
    mocks.notify.mockReset()
    mocks.attachFlashFeedback.mockReset()
    mocks.detachFlashFeedback.mockReset()
    mocks.attachEventCapturer.mockReset()

    mocks.clearModifiers.mockImplementation(() => mocks.order.push('clear-modifiers'))
    mocks.resetHit.mockImplementation(() => mocks.order.push('reset-hit'))
    mocks.attachFlashFeedback.mockImplementation(() => mocks.order.push('attach-feedback'))
    mocks.detachFlashFeedback.mockImplementation(() => mocks.order.push('detach-feedback'))

    mocks.attachEventCapturer.mockImplementation((dependencies: CapturerDependencies) => {
        mocks.order.push('attach-capturer')
        const handle = { detach: vi.fn(() => mocks.order.push('detach-capturer')) }
        mocks.handles.push(handle)
        return handle
    })
})

describe('useInputWiring', () => {
    test('mount 顺序：清零输入状态 → 注册反馈 → 挂载捕获者', () => {
        createWiring().mount()

        expect(mocks.order).toEqual(['clear-modifiers', 'reset-hit', 'attach-feedback', 'attach-capturer'])
    })

    test('容器缺失：报告开发者通道，不挂载捕获者', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        createWiring({ container: () => null }).mount()

        expect(mocks.attachEventCapturer).not.toHaveBeenCalled()
        expect(error).toHaveBeenCalledWith(expect.stringContaining('[INPUT_REJECTED]'), expect.any(Error))
        // 反馈不依赖容器：容器缺失时仍注册，由 dispose 注销
        expect(mocks.attachFlashFeedback).toHaveBeenCalledTimes(1)

        error.mockRestore()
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

    test('捕获者的命中查询与分派入口分别取自依赖与分派器', () => {
        const resolveHit = vi.fn(() => ({ hit: 'none' }) as HitProbe)
        const wiring = createWiring({ resolveHit })

        wiring.mount()

        const dependencies = mocks.attachEventCapturer.mock.calls[0]![0] as CapturerDependencies
        expect(dependencies.resolveHit).toBe(resolveHit)

        const event: InputEvent = { device: 'key', key: 'a', form: 'press', hit: '*', modifiers: '' }
        expect(dependencies.dispatch(event)).toBe(false)
    })

    test('dispose 解绑捕获者后注销反馈', () => {
        const wiring = createWiring()

        wiring.mount()
        mocks.order.length = 0
        wiring.dispose()

        expect(mocks.order).toEqual(['detach-capturer', 'detach-feedback'])
    })
})

function createWiring(
    overrides: { container?: () => HTMLElement | null; resolveHit?: (position: Point) => HitProbe } = {},
) {
    return useInputWiring({
        container: overrides.container ?? (() => document.createElement('div')),
        resolveHit: overrides.resolveHit ?? (() => ({ hit: 'none' })),
        activeBindings: () => [],
    })
}
