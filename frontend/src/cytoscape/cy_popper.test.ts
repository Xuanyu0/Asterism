/**
 * cy_popper 锚定模块单元测试。
 *
 * @remarks
 * 覆盖：扩展注册幂等、popperFactory 的缺省定位（placement 'right' + strategy 'fixed'、
 * **不注入默认 middleware**——flip/shift 会把浮窗翻到左侧，违背设计文档"永远在右侧"）、
 * attachElementPopper 的 update/destroy 契约与事件绑定、边锚定默认中点行为、
 * 目标不存在时 no-op 兜底。测试边界：
 * - computePosition 被 mock（捕获调用参数）；flip / shift / limitShift 保持真实实现，
 *   供调用方显式传入时透传
 * - attachElementPopper 使用 mock cy（getElementById / on / off / popper）
 */

import { attachElementPopper, popperFactory, registerPopperExtension } from './cy_popper'

import type { Core } from 'cytoscape'

const { mockComputePosition } = vi.hoisted(() => ({
    mockComputePosition: vi.fn(),
}))

vi.mock('@floating-ui/dom', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@floating-ui/dom')>()
    return {
        ...actual,
        computePosition: mockComputePosition,
    }
})

beforeEach(() => {
    mockComputePosition.mockReset()
})

afterEach(() => {
    vi.unstubAllGlobals()
})

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((res) => {
        resolve = res
    })
    return { promise, resolve }
}

describe('registerPopperExtension', () => {
    test('可重复调用不抛错（cytoscape 重复注册扩展为覆盖写）', () => {
        expect(() => {
            registerPopperExtension()
            registerPopperExtension()
        }).not.toThrow()
    })
})

describe('popperFactory', () => {
    test('缺省 placement right + strategy fixed、不注入默认 middleware，初始定位写入 left/top', async () => {
        const content = document.createElement('div')
        const ref = {
            getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 10,
                height: 10,
                right: 10,
                bottom: 10,
            }),
        }

        mockComputePosition.mockResolvedValue({ x: 100, y: 200 })

        const handle = popperFactory(ref as unknown as Pick<Element, 'getBoundingClientRect'>, content)
        handle.update()

        expect(mockComputePosition).toHaveBeenCalledTimes(2)

        const options = mockComputePosition.mock.calls.at(-1)![2]

        // 缺省 placement 必须为 'right'（"目标右侧"验收契约；floating-ui 默认是 'bottom'）
        expect(options.placement).toBe('right')

        // 缺省 strategy 必须为 'fixed'（相对视口定位——absolute 会让超出视口的
        // 浮窗撑大文档触发滚动条，fixed 不撑大文档、浮窗钉在视口位置）
        expect(options.strategy).toBe('fixed')

        // 不注入默认 middleware——flip/shift 会在视口空间不足时把浮窗翻转到目标左侧，
        // 违背设计文档"浮空窗永远显示在被操作对象右侧"（L1 优先，见 011 步骤文档）
        expect(options.middleware).toBeUndefined()

        // computePosition 异步：等待微任务后断言 left/top 已写入
        await Promise.resolve()
        await Promise.resolve()
        expect(content.style.left).toBe('100px')
        expect(content.style.top).toBe('200px')
    })

    test('调用方 options 可覆盖 middleware', () => {
        const content = document.createElement('div')
        const ref = {
            getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 10,
                height: 10,
                right: 10,
                bottom: 10,
            }),
        }

        mockComputePosition.mockResolvedValue({ x: 0, y: 0 })

        popperFactory(ref as unknown as Pick<Element, 'getBoundingClientRect'>, content, { middleware: [] })

        const options = mockComputePosition.mock.calls.at(-1)![2]
        expect(options.middleware).toEqual([])
    })

    test('调用方显式传 options.placement 可覆盖默认 right', () => {
        const content = document.createElement('div')
        const ref = {
            getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 10,
                height: 10,
                right: 10,
                bottom: 10,
            }),
        }

        mockComputePosition.mockResolvedValue({ x: 0, y: 0 })

        popperFactory(ref as unknown as Pick<Element, 'getBoundingClientRect'>, content, { placement: 'bottom-start' })

        const options = mockComputePosition.mock.calls.at(-1)![2]
        expect(options.placement).toBe('bottom-start')
    })

    test('旧一次异步计算晚到时，不覆盖较新的定位结果', async () => {
        const content = document.createElement('div')
        const ref = {
            getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 10,
                height: 10,
                right: 10,
                bottom: 10,
            }),
        }
        const first = deferred<{ x: number; y: number }>()
        const second = deferred<{ x: number; y: number }>()
        mockComputePosition.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise)

        const handle = popperFactory(ref as unknown as Pick<Element, 'getBoundingClientRect'>, content)
        handle.update()

        second.resolve({ x: 200, y: 300 })
        await Promise.resolve()
        await Promise.resolve()
        expect(content.style.left).toBe('200px')
        expect(content.style.top).toBe('300px')

        first.resolve({ x: 10, y: 20 })
        await Promise.resolve()
        await Promise.resolve()
        expect(content.style.left).toBe('200px')
        expect(content.style.top).toBe('300px')
    })

    test('destroy 丢弃未完成的异步写入', async () => {
        const content = document.createElement('div')
        const ref = {
            getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 10,
                height: 10,
                right: 10,
                bottom: 10,
            }),
        }
        const pending = deferred<{ x: number; y: number }>()
        mockComputePosition.mockImplementationOnce(() => pending.promise)

        const handle = popperFactory(ref as unknown as Pick<Element, 'getBoundingClientRect'>, content)
        handle.destroy()
        pending.resolve({ x: 50, y: 60 })
        await Promise.resolve()
        await Promise.resolve()

        expect(content.style.left).toBe('')
        expect(content.style.top).toBe('')
    })
})

describe('attachElementPopper', () => {
    test('返回 update/destroy；update 调 popper.update；destroy 解绑事件并清理 popper', () => {
        const mockUpdate = vi.fn()
        const mockPopperDestroy = vi.fn()
        const mockEleOn = vi.fn()
        const mockEleOff = vi.fn()
        const mockCyOn = vi.fn()
        const mockCyOff = vi.fn()

        const mockPopper = vi.fn(() => ({
            update: mockUpdate,
            destroy: mockPopperDestroy,
        }))
        const ele = {
            length: 1,
            popper: mockPopper,
            on: mockEleOn,
            off: mockEleOff,
        }
        const cy = {
            getElementById: vi.fn(() => ele),
            on: mockCyOn,
            off: mockCyOff,
        }

        const contentEl = document.createElement('div')
        const handle = attachElementPopper(cy as unknown as Core, 'node-g1', contentEl)

        expect(cy.getElementById).toHaveBeenCalledWith('node-g1')
        // content 传入 + popper 选项；不覆盖 renderedPosition（沿用扩展默认锚点）
        expect(mockPopper).toHaveBeenCalledWith({
            content: contentEl,
            popper: undefined,
        })
        expect(mockEleOn).toHaveBeenCalledWith('position', expect.any(Function))
        expect(mockCyOn).toHaveBeenCalledWith('pan zoom resize', expect.any(Function))

        handle.update()
        expect(mockUpdate).toHaveBeenCalledTimes(1)

        handle.destroy()
        expect(mockEleOff).toHaveBeenCalledWith('position', undefined, expect.any(Function))
        expect(mockCyOff).toHaveBeenCalledWith('pan zoom resize', expect.any(Function))
        expect(mockPopperDestroy).toHaveBeenCalledTimes(1)
    })

    test('边锚定：不覆盖 renderedPosition，沿用 cytoscape-popper 默认包围盒中心（即中点）', () => {
        const mockPopper = vi.fn((_opts: Record<string, unknown>) => ({
            update: vi.fn(),
        }))
        const ele = { length: 1, popper: mockPopper, on: vi.fn(), off: vi.fn() }
        const cy = {
            getElementById: vi.fn(() => ele),
            on: vi.fn(),
            off: vi.fn(),
        }

        const contentEl = document.createElement('div')
        attachElementPopper(cy as unknown as Core, 'edge-g12', contentEl)

        const popperOpts = mockPopper.mock.calls[0]![0]
        expect(popperOpts.content).toBe(contentEl)
        expect(popperOpts.renderedPosition).toBeUndefined()
    })

    test('内容尺寸与边端点位置变化经 rAF 合并更新，销毁时断开观察与监听', () => {
        const mockUpdate = vi.fn()
        const mockPopperDestroy = vi.fn()
        const mockPopper = vi.fn(() => ({
            update: mockUpdate,
            destroy: mockPopperDestroy,
        }))
        const mockEleOn = vi.fn()
        const mockEleOff = vi.fn()
        const mockSourceOn = vi.fn()
        const mockSourceOff = vi.fn()
        const mockTargetOn = vi.fn()
        const mockTargetOff = vi.fn()
        const source = { on: mockSourceOn, off: mockSourceOff }
        const target = { on: mockTargetOn, off: mockTargetOff }
        const ele = {
            length: 1,
            popper: mockPopper,
            on: mockEleOn,
            off: mockEleOff,
            isEdge: () => true,
            source: () => source,
            target: () => target,
        }
        const cy = {
            getElementById: vi.fn(() => ele),
            on: vi.fn(),
            off: vi.fn(),
        }

        const observerInstances: Array<{
            callback: ResizeObserverCallback
            observe: ReturnType<typeof vi.fn>
            disconnect: ReturnType<typeof vi.fn>
        }> = []
        class FakeResizeObserver {
            callback: ResizeObserverCallback
            observe = vi.fn()
            disconnect = vi.fn()
            unobserve = vi.fn()
            constructor(callback: ResizeObserverCallback) {
                this.callback = callback
                observerInstances.push(this)
            }
        }
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)

        let rafCallback: FrameRequestCallback | null = null
        const requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
            rafCallback = callback
            return 1
        })
        const cancelAnimationFrame = vi.fn()
        vi.stubGlobal('requestAnimationFrame', requestAnimationFrame)
        vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame)

        const contentEl = document.createElement('div')
        const handle = attachElementPopper(cy as unknown as Core, 'edge-g1', contentEl)

        expect(observerInstances).toHaveLength(1)
        expect(observerInstances[0]!.observe).toHaveBeenCalledWith(contentEl)
        expect(mockSourceOn).toHaveBeenCalledWith('position', expect.any(Function))
        expect(mockTargetOn).toHaveBeenCalledWith('position', expect.any(Function))

        const sourceHandler = mockSourceOn.mock.calls[0]![1] as () => void
        const observerCallback = observerInstances[0]!.callback
        observerCallback([], observerInstances[0] as unknown as ResizeObserver)
        sourceHandler()
        expect(requestAnimationFrame).toHaveBeenCalledTimes(1)

        rafCallback!(16)
        expect(mockUpdate).toHaveBeenCalledTimes(1)

        sourceHandler()
        expect(requestAnimationFrame).toHaveBeenCalledTimes(2)

        handle.destroy()
        expect(cancelAnimationFrame).toHaveBeenCalledTimes(1)
        expect(observerInstances[0]!.disconnect).toHaveBeenCalledTimes(1)
        expect(mockSourceOff).toHaveBeenCalledWith('position', undefined, sourceHandler)
        expect(mockTargetOff).toHaveBeenCalledWith('position', undefined, expect.any(Function))
        expect(mockPopperDestroy).toHaveBeenCalledTimes(1)
    })

    test('目标元素不存在时返回 no-op 句柄，不抛错、不绑定事件', () => {
        const cy = {
            getElementById: vi.fn(() => ({ length: 0 })),
            on: vi.fn(),
            off: vi.fn(),
        }

        const contentEl = document.createElement('div')
        const handle = attachElementPopper(cy as unknown as Core, 'missing', contentEl)

        expect(() => {
            handle.update()
            handle.destroy()
        }).not.toThrow()
        expect(cy.on).not.toHaveBeenCalled()
    })
})
