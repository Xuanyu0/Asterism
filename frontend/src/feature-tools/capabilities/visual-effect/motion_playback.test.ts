/**
 * 位置播放接口的单元测试。
 *
 * @remarks
 * 用可驱动的 rAF 替身手动排帧，不依赖真实时间；减少动态效果以 matchMedia 替身模拟。
 */

import { playNodeMotion } from './motion_playback'

import type { MotionPlayback } from './motion_playback'

const raf = vi.hoisted(() => {
    let nextId = 1
    const pending = new Map<number, FrameRequestCallback>()

    return {
        pending,
        request(callback: FrameRequestCallback): number {
            const id = nextId++
            pending.set(id, callback)
            return id
        },
        cancel(id: number): void {
            pending.delete(id)
        },
        flush(now: number): void {
            const callbacks = [...pending.values()]
            pending.clear()
            for (const callback of callbacks) callback(now)
        },
        reset(): void {
            pending.clear()
            nextId = 1
        },
    }
})

beforeEach(() => {
    raf.reset()
    vi.stubGlobal('requestAnimationFrame', raf.request)
    vi.stubGlobal('cancelAnimationFrame', raf.cancel)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('playNodeMotion', () => {
    test('按缓动逐帧产出位置，到达目标后触发完成回调', () => {
        const positions: Array<{ x: number; y: number }> = []
        const onDone = vi.fn()

        playNodeMotion(
            { x: 0, y: 0 },
            { x: 100, y: 200 },
            { durationMs: 1000, easing: 'ease-out', onFrame: (position) => positions.push(position), onDone },
        )

        raf.flush(1000)
        expect(positions).toEqual([{ x: 0, y: 0 }])
        expect(onDone).not.toHaveBeenCalled()

        raf.flush(1500)
        expect(positions[1]).toEqual({ x: 87.5, y: 175 })
        expect(onDone).not.toHaveBeenCalled()

        raf.flush(2000)
        expect(positions[2]).toEqual({ x: 100, y: 200 })
        expect(onDone).toHaveBeenCalledTimes(1)
        expect(raf.pending.size).toBe(0)
    })

    test('linear 按时间进度线性插值', () => {
        const positions: Array<{ x: number; y: number }> = []

        playNodeMotion(
            { x: 0, y: 0 },
            { x: 100, y: 100 },
            { durationMs: 100, easing: 'linear', onFrame: (position) => positions.push(position) },
        )

        raf.flush(0)
        raf.flush(50)

        expect(positions.at(-1)).toEqual({ x: 50, y: 50 })
    })

    test('retarget 更换目标点，仍从原起点按进度插值', () => {
        const positions: Array<{ x: number; y: number }> = []

        const playback = playNodeMotion(
            { x: 0, y: 0 },
            { x: 0, y: 100 },
            { durationMs: 1000, easing: 'ease-out', onFrame: (position) => positions.push(position) },
        )

        raf.flush(0)
        raf.flush(500)
        playback.retarget({ x: 100, y: 100 })
        raf.flush(750)

        expect(positions.at(-1)).toEqual({ x: 98.4375, y: 98.4375 })

        raf.flush(1000)
        expect(positions.at(-1)).toEqual({ x: 100, y: 100 })
    })

    test('cancel 后不再触发任何回调', () => {
        const onFrame = vi.fn()
        const onDone = vi.fn()

        const playback = playNodeMotion(
            { x: 0, y: 0 },
            { x: 10, y: 10 },
            { durationMs: 100, easing: 'ease-out', onFrame, onDone },
        )
        playback.cancel()

        raf.flush(0)
        raf.flush(100)

        expect(onFrame).not.toHaveBeenCalled()
        expect(onDone).not.toHaveBeenCalled()
    })

    test('帧回调内 cancel：不调度下一帧，也不触发完成回调', () => {
        const onDone = vi.fn()
        let playback: MotionPlayback | null = null
        const onFrame = vi.fn(() => playback?.cancel())

        playback = playNodeMotion(
            { x: 0, y: 0 },
            { x: 10, y: 10 },
            { durationMs: 100, easing: 'linear', onFrame, onDone },
        )

        raf.flush(0)
        expect(onFrame).toHaveBeenCalledTimes(1)
        expect(raf.pending.size).toBe(0)

        raf.flush(100)
        expect(onFrame).toHaveBeenCalledTimes(1)
        expect(onDone).not.toHaveBeenCalled()
    })

    test('到达目标的帧回调内 cancel 也不触发完成回调', () => {
        const onDone = vi.fn()
        let playback: MotionPlayback | null = null
        const onFrame = vi.fn(() => playback?.cancel())

        playback = playNodeMotion(
            { x: 0, y: 0 },
            { x: 10, y: 20 },
            { durationMs: 0, easing: 'linear', onFrame, onDone },
        )

        raf.flush(0)

        expect(onFrame).toHaveBeenCalledWith({ x: 10, y: 20 })
        expect(onDone).not.toHaveBeenCalled()
    })

    test('减少动态效果时首帧直接到达目标', () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: true })),
        )
        const positions: Array<{ x: number; y: number }> = []
        const onDone = vi.fn()

        playNodeMotion(
            { x: 0, y: 0 },
            { x: 10, y: 20 },
            { durationMs: 1000, easing: 'ease-out', onFrame: (position) => positions.push(position), onDone },
        )

        raf.flush(0)

        expect(positions).toEqual([{ x: 10, y: 20 }])
        expect(onDone).toHaveBeenCalledTimes(1)
        expect(raf.pending.size).toBe(0)
    })
})
