/**
 * pan_latency.test.ts
 *
 * 功能：
 *     中键平移探针的单元测试：按“绘制帧”结算样本，位置偏差在 pan 同步时为 0、
 *     pan 落后时等于指针与 pan 的位移差。
 *
 * 规则：
 *     1. 用假 Cytoscape 实例挂在容器的私有挂载点上，不启动真渲染器。
 *     2. 绘制回调由测试手动触发，模拟渲染器的 `willDraw` 帧。
 */

import { disablePanLatencyProbe, enablePanLatencyProbe, reportPanLatency } from './pan_latency'

const VIEWPORT = 800

let renderCallback: ((willDraw: boolean, startTime: number) => void) | null = null
let renderEndCallback: (() => void) | null = null
const pan = { x: 0, y: 0 }

const container = document.createElement('div')
container.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: VIEWPORT, bottom: VIEWPORT, width: VIEWPORT, height: VIEWPORT }) as DOMRect
;(container as unknown as { _cyreg: unknown })._cyreg = {
    cy: {
        pan: () => pan,
        zoom: () => 1,
        extent: () => ({ w: 800, h: 600 }),
        elements: () => ({ length: 0 }),
        container: () => container,
        renderer: () => ({
            beforeRender: (callback: (willDraw: boolean, startTime: number) => void) => {
                renderCallback = callback
            },
        }),
        on: (event: string, handler: () => void) => {
            if (event === 'render') renderEndCallback = handler
        },
    },
}

document.body.appendChild(container)

function dispatchPointer(type: string, x: number, y: number, button = 0): void {
    // jsdom 没有 PointerEvent 构造器：用 MouseEvent 驱动，探针只读坐标与时间戳
    container.dispatchEvent(new MouseEvent(type, { bubbles: true, button, clientX: x, clientY: y }))
}

/** 取最后一次 report 里某一行的统计。 */
function lastRow(table: ReturnType<typeof vi.spyOn>, label: string): Record<string, unknown> | undefined {
    const rows = table.mock.calls.at(-1)?.[0] as Array<Record<string, unknown>> | undefined
    return rows?.find((row) => row['指标'] === label)
}

afterEach(() => {
    disablePanLatencyProbe()
})

test('pan 与指针同步时位置偏差为 0，pan 落后时等于两者的位移差', () => {
    const table = vi.spyOn(console, 'table').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})

    enablePanLatencyProbe()
    expect(renderCallback).not.toBeNull()

    // 中键从 (100,100) 开始，指针右移 60，pan 同步右移 60
    dispatchPointer('pointerdown', 100, 100, 1)
    dispatchPointer('pointermove', 160, 100)
    // 原地改：cy.pan() 返回内部对象本身，探针须在按下时拷贝起点
    pan.x = 60
    renderCallback?.(true, performance.now())
    renderEndCallback?.()

    reportPanLatency()
    expect(lastRow(table, '指针与 pan 位移差 (px)')?.max).toBe('0.0')

    // 指针再右移 100，pan 不动：偏差等于这 100
    dispatchPointer('pointermove', 260, 100)
    renderCallback?.(true, performance.now())
    renderEndCallback?.()

    reportPanLatency()
    expect(lastRow(table, '指针与 pan 位移差 (px)')?.max).toBe('100.0')
})
