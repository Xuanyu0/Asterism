/**
 * 中键平移的输入延迟探针。
 *
 * @remarks
 * 三个时刻都以 `performance.now()` 为轴：
 * - 采样：`getCoalescedEvents()` 最后一条的时间戳，最接近指针真实到达的位置
 * - 到达：本模块监听回调的入口
 * - 绘制：Cytoscape 渲染器 `beforeRender` 触发且 `willDraw` 为真的时刻
 *
 * 像素上屏与合成延迟观测不到，所以绘制时刻是可见延迟的下界。
 * 探针只读状态，不介入平移链路：中键抬起后自动打印本次拖拽的统计。
 */

import type { Point } from '@/input/types'

import { DEFAULT_LAYOUT_PARAMETERS } from '@my-project/graph-engine'

declare global {
    interface Window {
        panLatency: PanLatencyProbe
    }
}

/** 探针的对外操作，控制台经 `window.panLatency` 使用。 */
export interface PanLatencyProbe {
    /** 开始采集；此后每次中键拖拽结束时自动打印。 */
    enable(): void
    /** 停止采集，丢弃未打印的样本。 */
    disable(): void
    /** 打印本次会话累计的统计。 */
    report(): void
}

/** 一帧的记账。 */
interface FrameSample {
    /** 事件采样 → 到达 JS 回调 */
    inputDelay: number
    /** 事件采样 → 该帧开始绘制 */
    inputToDraw: number
    /** 与上一条采样的间隔；偏大说明事件派发被卡 */
    gap: number
    /** 距离上一次绘制的间隔；远大于刷新周期说明掉帧 */
    frameGap: number
    /** 上一帧的绘制耗时（Cytoscape 统计，只含主画布） */
    drawCost: number
    /** 本帧从 render 开始到 render 事件结束：主画布 + 挂在 render 上的其他绘制 */
    renderTotal: number
    /** 指针位移与 pan 位移之差；同步累加下应恒为 0 */
    positionLag: number
}

/** 尚未被绘制帧消费的采样。 */
interface PendingMark {
    sampledAt: number
    arrivedAt: number
    position: Point
    gap: number
}

/** 渲染器只需要这几个能力。 */
interface ProbedRenderer {
    beforeRender(callback: (willDraw: boolean, startTime: number) => void, priority: number): void
    /** Cytoscape 自己统计的上一帧绘制耗时 */
    lastRedrawTime?: number
}

/** 探针用到的 Cytoscape 子集。 */
interface ProbedCy {
    pan(): Point
    zoom(): number
    extent(): { w: number; h: number }
    elements(): { length: number }
    container(): HTMLElement | null
    renderer(): ProbedRenderer
    on(event: string, handler: () => void): void
}

/** Cytoscape 把实例挂在容器元素上。 */
interface CyHost {
    _cyreg?: { cy?: ProbedCy }
}

let enabled = false
let panning = false
let cy: ProbedCy | null = null
let hookedRenderer: ProbedRenderer | null = null
let hookedCy: ProbedCy | null = null
let pointerStart: Point = { x: 0, y: 0 }
let panStart: Point = { x: 0, y: 0 }
let lastSampledAt: number | null = null
let lastDrawAt: number | null = null
let pending: PendingMark | null = null
let frameInFlight: FrameSample | null = null
let renderStartedAt: number | null = null
let run: FrameSample[] = []

/** 浏览器自己的帧探针：不依赖 Cytoscape 是否绘制。 */
let rafHandle: number | null = null
let lastRafAt: number | null = null
let frameGaps: number[] = []
let vsyncLags: number[] = []
let moveCount = 0
const history: FrameSample[] = []

/**
 * 打开采集。
 *
 * @remarks
 * 渲染器只在画布挂载后才存在，因此这里才查找实例；找不到时提示稍后再调。
 */
export function enablePanLatencyProbe(): void {
    if (!ensureHooked()) {
        console.warn('[panLatency] 尚未找到 Cytoscape 实例，等画布挂载后再调用')
        return
    }
    enabled = true
    pending = null
    run = []
    startFrameProbe()
    console.info('[panLatency] 开始采集：按住中键拖拽，松开后打印')
}

/** 关闭采集并丢弃本轮的半成品样本。 */
export function disablePanLatencyProbe(): void {
    enabled = false
    panning = false
    pending = null
    frameInFlight = null
    renderStartedAt = null
    run = []
    frameGaps = []
    vsyncLags = []
    moveCount = 0
    stopFrameProbe()
}

/** 打印至今累计的统计。 */
export function reportPanLatency(): void {
    if (history.length === 0) {
        console.info('[panLatency] 还没有样本')
        return
    }
    console.table([
        { 指标: '采样 → 到达 JS (ms)', ...describe(history.map((sample) => sample.inputDelay)) },
        { 指标: '采样 → 本帧开画 (ms)', ...describe(history.map((sample) => sample.inputToDraw)) },
        { 指标: '相邻采样间隔 (ms)', ...describe(history.map((sample) => sample.gap)) },
        { 指标: '相邻绘制间隔 (ms)', ...describe(history.map((sample) => sample.frameGap)) },
        { 指标: '主画布绘制耗时 (ms)', ...describe(history.map((sample) => sample.drawCost)) },
        { 指标: '整帧渲染耗时 (ms)', ...describe(history.map((sample) => sample.renderTotal)) },
        { 指标: '指针与 pan 位移差 (px)', ...describe(history.map((sample) => sample.positionLag)) },
    ])
    console.info(`[panLatency] 累计 ${history.length} 帧`)
}

window.addEventListener('pointerdown', handlePointerDown, true)
window.addEventListener('pointermove', handlePointerMove, true)
window.addEventListener('pointerup', handlePointerUp, true)

// ── 私有函数 ──

/** 找到画布实例并挂上绘制回调；渲染器换过（HMR）时重新挂。 */
function ensureHooked(): boolean {
    const found = findProbedCy()
    if (found === null) return false

    cy = found
    const renderer = found.renderer()
    if (hookedRenderer !== renderer) {
        renderer.beforeRender(onBeforeRender, -1e9)
        hookedRenderer = renderer
    }
    // render 事件回调排在格点层之后：注册顺序决定，先挂的先跑
    if (hookedCy !== found) {
        found.on('render', onRenderEnd)
        hookedCy = found
    }
    return true
}

/** 中键按下且落在画布内才开始一轮。 */
function handlePointerDown(event: PointerEvent): void {
    if (!enabled || event.button !== 1 || cy === null) return

    const bounds = cy.container()?.getBoundingClientRect()
    if (bounds === undefined) return
    if (event.clientX < bounds.left || event.clientX > bounds.right) return
    if (event.clientY < bounds.top || event.clientY > bounds.bottom) return

    // 容器左上角即视口原点，渲染坐标与 client 坐标一致
    panning = true
    run = []
    lastSampledAt = null
    lastDrawAt = null
    pending = null
    frameInFlight = null
    renderStartedAt = null
    frameGaps = []
    vsyncLags = []
    moveCount = 0
    lastRafAt = null
    pointerStart = { x: event.clientX, y: event.clientY }
    // cy.pan() 返回内部对象本身，直接持有会被后续 panBy 改写
    panStart = { ...cy.pan() }
}

/** 记录本次事件的采样；等下一帧绘制时结算。 */
function handlePointerMove(event: PointerEvent): void {
    if (!enabled || !panning) return

    const latest = pickLatestSample(event)
    const sampledAt = latest.timeStamp
    const gap = lastSampledAt === null ? 0 : sampledAt - lastSampledAt
    lastSampledAt = sampledAt
    moveCount++

    pending = {
        sampledAt,
        arrivedAt: performance.now(),
        position: { x: latest.clientX, y: latest.clientY },
        gap,
    }
}

/** 中键抬起：等这一帧画完再结算本轮。 */
function handlePointerUp(event: PointerEvent): void {
    if (!panning || event.button !== 1) return

    panning = false
    requestAnimationFrame(printRun)
}

/** 该帧画了画布才结算：此时绘制的就是当前 pan。 */
function onBeforeRender(willDraw: boolean): void {
    if (!willDraw || pending === null || cy === null) return

    const mark = pending
    pending = null
    const pan = cy.pan()
    const drawAt = performance.now()
    const frameGap = lastDrawAt === null ? 0 : drawAt - lastDrawAt
    lastDrawAt = drawAt

    frameInFlight = {
        inputDelay: mark.arrivedAt - mark.sampledAt,
        inputToDraw: drawAt - mark.sampledAt,
        gap: mark.gap,
        frameGap,
        drawCost: hookedRenderer?.lastRedrawTime ?? 0,
        renderTotal: 0,
        positionLag: Math.hypot(
            pan.x - panStart.x - (mark.position.x - pointerStart.x),
            pan.y - panStart.y - (mark.position.y - pointerStart.y),
        ),
    }
    renderStartedAt = drawAt
}

/** render 事件收尾：此时挂在 render 上的绘制（如格点层）也跑完了。 */
function onRenderEnd(): void {
    if (frameInFlight === null || renderStartedAt === null) return

    frameInFlight.renderTotal = performance.now() - renderStartedAt
    run.push(frameInFlight)
    history.push(frameInFlight)
    frameInFlight = null
    renderStartedAt = null
}

/** 打印上一轮拖拽并清空。 */
function printRun(): void {
    if (run.length === 0) return

    console.table([
        { 指标: '采样 → 到达 JS (ms)', ...describe(run.map((sample) => sample.inputDelay)) },
        { 指标: '采样 → 本帧开画 (ms)', ...describe(run.map((sample) => sample.inputToDraw)) },
        { 指标: '相邻采样间隔 (ms)', ...describe(run.map((sample) => sample.gap)) },
        { 指标: '浏览器帧间隔 (ms)', ...describe(frameGaps) },
        { 指标: 'vsync 后开工 (ms)', ...describe(vsyncLags) },
        { 指标: '相邻绘制间隔 (ms)', ...describe(run.map((sample) => sample.frameGap)) },
        { 指标: '主画布绘制耗时 (ms)', ...describe(run.map((sample) => sample.drawCost)) },
        { 指标: '整帧渲染耗时 (ms)', ...describe(run.map((sample) => sample.renderTotal)) },
        { 指标: '指针与 pan 位移差 (px)', ...describe(run.map((sample) => sample.positionLag)) },
    ])
    console.info(
        `[panLatency] ${run.length} 帧 | move ${moveCount} 次（${(moveCount / Math.max(run.length, 1)).toFixed(1)}/帧）` +
            ` | 窗口 ${innerWidth}×${innerHeight} | dpr ${window.devicePixelRatio}` +
            ` | zoom ${cy?.zoom().toFixed(2) ?? '?'} | 元素 ${cy?.elements().length ?? '?'}` +
            ` | 视口模型范围 ${cy ? `${Math.round(cy.extent().w)}×${Math.round(cy.extent().h)}` : '?'}` +
            ` | 格点约 ${gridDotCount()} 点/帧`,
    )
    run = []
}

/** 分位数摘要。 */
function describe(values: number[]): { P50: string; P95: string; max: string; n: number } {
    const sorted = [...values].sort((a, b) => a - b)
    const at = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))] ?? 0

    return { P50: at(0.5).toFixed(1), P95: at(0.95).toFixed(1), max: at(1).toFixed(1), n: sorted.length }
}

/** 当前视口下格点层每帧要画的点数量。 */
function gridDotCount(): number {
    if (cy === null) return 0

    const { w, h } = cy.extent()
    const unit = DEFAULT_LAYOUT_PARAMETERS.unitDistance
    return Math.round(w / unit) * Math.round(h / unit)
}

/** 取合并事件里最新的一条采样：它对应指针此刻的位置。 */
function pickLatestSample(event: PointerEvent): PointerEvent {
    const coalesced = event.getCoalescedEvents?.() ?? []
    return coalesced.at(-1) ?? event
}

/** 浏览器自己的帧节奏：与 Cytoscape 是否绘制无关，只在拖拽中记账。 */
function startFrameProbe(): void {
    if (rafHandle !== null) return

    const tick = (timestamp: number): void => {
        const now = performance.now()
        if (panning) {
            if (lastRafAt !== null) frameGaps.push(now - lastRafAt)
            vsyncLags.push(now - timestamp)
        }
        lastRafAt = now
        rafHandle = requestAnimationFrame(tick)
    }

    rafHandle = requestAnimationFrame(tick)
}

function stopFrameProbe(): void {
    if (rafHandle !== null) cancelAnimationFrame(rafHandle)
    rafHandle = null
    lastRafAt = null
}

/** 遍历容器找 Cytoscape 的挂载点。 */
function findProbedCy(): ProbedCy | null {
    for (const element of document.querySelectorAll<HTMLElement>('div')) {
        const candidate = (element as CyHost)._cyreg?.cy
        if (candidate !== undefined) return candidate
    }
    return null
}

window.panLatency = { enable: enablePanLatencyProbe, disable: disablePanLatencyProbe, report: reportPanLatency }
