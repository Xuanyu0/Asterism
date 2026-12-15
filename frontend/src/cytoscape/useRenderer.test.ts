/**
 * useRenderer 样式声明机制单元测试。
 *
 * @remarks
 * jsdom 下不挂载真实 Cytoscape，以可控假实例替换 cytoscape 模块，
 * 断言内联样式写入、逐属性补间句柄与整图重建后的重放。
 */

import { ref } from 'vue'

import { useRenderer } from './useRenderer'

import type { GraphData } from '@my-project/graph-engine'

const harness = vi.hoisted(() => {
    type StyleValues = Record<string, number | string>

    interface AnimationCall {
        id: string
        name: string
        value: number | string
        startValue: number | string | undefined
        options: Record<string, unknown>
        stopped: boolean
        play(): void
        complete(): void
    }

    /** 一次动画：临时样式动画由 animate 创建，声明补间由 animation 创建。 */
    interface FakeTween {
        kind: 'temporary' | 'declaration'
        names: string[]
        start: StyleValues
        target: StyleValues
        options: Record<string, unknown>
        stopped: boolean
        call?: AnimationCall
    }

    interface FakeElement {
        length: number
        bypass: Map<string, number | string>
        style: ReturnType<typeof vi.fn>
        removeStyle: ReturnType<typeof vi.fn>
        numericStyle: ReturnType<typeof vi.fn>
        position: ReturnType<typeof vi.fn>
        animate: ReturnType<typeof vi.fn>
        animation: ReturnType<typeof vi.fn>
        stop: ReturnType<typeof vi.fn>
        addClass: ReturnType<typeof vi.fn>
        removeClass: ReturnType<typeof vi.fn>
        /** 让运行中的临时动画走到终点：先写终值再触发完成回调。 */
        finishTemporary(): void
    }

    const BASE: StyleValues = {
        width: 10,
        opacity: 1,
        'border-width': 2,
        'border-color': '#000000',
        'line-style': 'solid',
        events: 'yes',
        'background-position': '0 0',
    }

    const PROPERTIES: Record<string, { type: Record<string, unknown> }> = {
        width: { type: { number: true } },
        opacity: { type: { number: true } },
        'border-width': { type: { number: true } },
        'border-color': { type: { color: true } },
        'line-style': { type: { enums: ['solid', 'dashed'] } },
        events: { type: { enums: ['yes', 'no'] } },
        'background-position': { type: { multiple: true, number: true } },
        'background-clip': { type: { multiple: true, enums: ['none', 'node'] } },
    }

    const DEFAULT_IDS = ['node-1', 'node-2']
    const elements = new Map<string, FakeElement>()
    const animationCalls: AnimationCall[] = []
    const emptyElement = { length: 0 } as FakeElement

    function findElement(id: string): FakeElement {
        return elements.get(id) ?? emptyElement
    }

    function createElement(id: string): FakeElement {
        const bypass = new Map<string, number | string>()
        const live: FakeTween[] = []

        // 动画首帧写到中间值；起点在动画创建时捕获，与真实库一致
        function writeMid(tween: FakeTween, name: string): void {
            const start = Number(tween.start[name] ?? BASE[name])
            const end = Number(tween.target[name])
            bypass.set(name, Number.isFinite(start) && Number.isFinite(end) ? (start + end) / 2 : tween.target[name]!)
        }

        function captureStart(target: StyleValues): StyleValues {
            const start: StyleValues = {}
            for (const name of Object.keys(target)) {
                start[name] = bypass.get(name) ?? BASE[name]!
            }
            return start
        }

        const element: FakeElement = {
            length: 1,
            bypass,
            style: vi.fn((name: string, value: number | string) => {
                bypass.set(name, value)
            }),
            removeStyle: vi.fn((names: string) => {
                for (const name of names.split(' ')) {
                    bypass.delete(name)
                }
            }),
            numericStyle: vi.fn((name: string) => bypass.get(name) ?? BASE[name]),
            position: vi.fn(),
            animate: vi.fn(),
            animation: vi.fn(),
            stop: vi.fn(),
            addClass: vi.fn(),
            removeClass: vi.fn(),
            finishTemporary: () => {
                for (const tween of [...live]) {
                    if (tween.kind !== 'temporary' || tween.stopped) continue
                    tween.stopped = true
                    for (const name of tween.names) {
                        bypass.set(name, tween.target[name]!)
                    }
                    ;(tween.options.complete as (() => void) | undefined)?.()
                }
            },
        }

        element.animate.mockImplementation((props: { style?: StyleValues }, params?: Record<string, unknown>) => {
            const style = props.style ?? {}
            const tween: FakeTween = {
                kind: 'temporary',
                names: Object.keys(style),
                start: captureStart(style),
                target: style,
                options: params ?? {},
                stopped: false,
            }
            live.push(tween)
            for (const name of tween.names) {
                writeMid(tween, name)
            }
            return element
        })

        element.animation.mockImplementation((options: Record<string, unknown>) => {
            const style = options.style as StyleValues
            const name = Object.keys(style)[0]!
            const value = style[name]!
            const start = captureStart(style)
            const call: AnimationCall = {
                id,
                name,
                value,
                startValue: start[name],
                options,
                stopped: false,
                play: () => writeMid(tween, name),
                complete: () => bypass.set(name, value),
            }
            const tween: FakeTween = {
                kind: 'declaration',
                names: [name],
                start,
                target: style,
                options,
                stopped: false,
                call,
            }
            animationCalls.push(call)
            live.push(tween)
            return {
                play: vi.fn(() => call.play()),
                stop: vi.fn(() => {
                    call.stopped = true
                    tween.stopped = true
                    const index = live.indexOf(tween)
                    if (index >= 0) {
                        live.splice(index, 1)
                    }
                }),
            }
        })

        // 真实库的 stop 只中止动画，不触发完成回调，也不清理已写入的内联样式
        element.stop.mockImplementation(() => {
            for (const tween of live) {
                tween.stopped = true
                if (tween.call) {
                    tween.call.stopped = true
                }
            }
            live.length = 0
        })

        elements.set(id, element)
        return element
    }

    const fakeCy = {
        getElementById: vi.fn(findElement),
        json: vi.fn(
            (config: { elements: { nodes: { data: { id: string } }[]; edges: { data: { id: string } }[] } }) => {
                elements.clear()
                for (const node of config.elements.nodes) {
                    createElement(node.data.id)
                }
                for (const edge of config.elements.edges) {
                    createElement(edge.data.id)
                }
            },
        ),
        resize: vi.fn(),
        style: vi.fn(() => ({ properties: PROPERTIES })),
        on: vi.fn(),
        off: vi.fn(),
        cyCanvas: vi.fn(() => ({
            getCanvas: () => ({ style: {} as Record<string, string>, getContext: () => null }),
            resetTransform: vi.fn(),
            clear: vi.fn(),
            setTransform: vi.fn(),
        })),
        destroy: vi.fn(),
    }

    function reset(): void {
        vi.clearAllMocks()
        animationCalls.length = 0
        elements.clear()
        for (const id of DEFAULT_IDS) {
            createElement(id)
        }
    }

    return {
        fakeCy,
        animationCalls,
        reset,
        element: findElement,
    }
})

vi.mock('cytoscape', () => ({
    default: Object.assign(
        vi.fn(() => harness.fakeCy),
        { use: vi.fn() },
    ),
}))

const MOTION = { durationMs: 120, easing: 'ease-out' } as const

function targets(entries: Record<string, Record<string, number | string>>) {
    return new Map<string, Readonly<Record<string, number | string>>>(Object.entries(entries))
}

function buildGraph(ids: string[]): GraphData {
    return {
        id: 'graph-root-1',
        kind: 'root',
        title: 'declare styles test',
        nodes: ids.map((id) => ({
            id,
            graphId: 'graph-root-1',
            role: 'knowledge' as const,
            kind: 'real' as const,
            label: id,
            degree: 1,
            position: { x: 0, y: 0 },
        })),
        edges: [],
        cognitiveState: { foldedDependencies: [] },
    }
}

let renderer: ReturnType<typeof useRenderer>

beforeEach(() => {
    renderer?.destroy()
    harness.reset()
    renderer = useRenderer(ref(document.createElement('div')))
    renderer.mount()
})

describe('declareStyles 入口与完整集合语义', () => {
    test('入口存在，未带 motion 时立刻写入内联样式', () => {
        expect(typeof renderer.declareStyles).toBe('function')

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))

        expect(harness.element('node-1').style).toHaveBeenCalledWith('opacity', 0.5)
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.5)
        expect(harness.animationCalls).toHaveLength(0)
    })

    test('再次声明是完整集合：未出现的元素撤销该 owner 的声明', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 }, 'node-2': { width: 40 } }))
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.8 } }))

        expect(harness.element('node-2').removeStyle).toHaveBeenCalledWith('width')
        expect(harness.element('node-2').bypass.size).toBe(0)
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.8)
    })

    test('空声明撤销该 owner', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5, width: 40 } }))
        renderer.declareStyles('tool-a', new Map())

        expect(harness.element('node-1').removeStyle).toHaveBeenCalledWith('opacity')
        expect(harness.element('node-1').removeStyle).toHaveBeenCalledWith('width')
        expect(harness.element('node-1').bypass.size).toBe(0)
    })
})

describe('覆盖顺序与跨 owner 回退', () => {
    test('后声明覆盖先声明；撤销后露出上一个声明', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { opacity: 0.2 } }))
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.2)

        renderer.declareStyles('tool-b', new Map())

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.5)
        expect(harness.element('node-1').removeStyle).not.toHaveBeenCalled()
    })

    test('无人覆盖时移除该属性的内联样式', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { opacity: 0.2 } }))
        renderer.declareStyles('tool-a', new Map())
        renderer.declareStyles('tool-b', new Map())

        expect(harness.element('node-1').removeStyle).toHaveBeenCalledWith('opacity')
        expect(harness.element('node-1').bypass.size).toBe(0)
    })

    test('同名属性的驼峰与连字符拼写互相覆盖', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { borderColor: '#ff0000' } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { 'border-color': '#00ff00' } }))

        expect(harness.element('node-1').bypass.get('border-color')).toBe('#00ff00')
    })
})

describe('声明内补间', () => {
    test('带 motion 时从当前渲染值过渡；不带时立刻写入', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)

        expect(harness.animationCalls).toHaveLength(1)
        expect(harness.animationCalls[0]).toMatchObject({
            id: 'node-1',
            name: 'opacity',
            value: 0.4,
            startValue: 1,
        })
        expect(harness.animationCalls[0]!.options).toMatchObject({ duration: 120, easing: 'ease-out' })
        expect(harness.element('node-1').style).not.toHaveBeenCalled()

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.8 } }))

        expect(harness.element('node-1').style).toHaveBeenCalledWith('opacity', 0.8)
        expect(harness.animationCalls).toHaveLength(1)
        expect(harness.animationCalls[0]!.stopped).toBe(true)
    })

    test('不可插值属性立刻写入，不参与补间', () => {
        renderer.declareStyles(
            'tool-a',
            targets({ 'node-1': { 'line-style': 'dashed', events: 'no', opacity: 0.4 } }),
            MOTION,
        )

        expect(harness.element('node-1').style).toHaveBeenCalledWith('line-style', 'dashed')
        expect(harness.element('node-1').style).toHaveBeenCalledWith('events', 'no')
        expect(harness.animationCalls.map((call) => call.name)).toEqual(['opacity'])
    })

    test('多值数值属性与颜色属性可插值', () => {
        renderer.declareStyles(
            'tool-a',
            targets({ 'node-1': { 'background-position': '10 10', 'border-color': '#ff0000' } }),
            MOTION,
        )

        expect(harness.animationCalls.map((call) => call.name)).toEqual(['background-position', 'border-color'])
    })

    test('枚举与多值混合的属性不可插值，立刻写入', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { 'background-clip': 'node' } }), MOTION)

        expect(harness.element('node-1').style).toHaveBeenCalledWith('background-clip', 'node')
        expect(harness.animationCalls).toHaveLength(0)
    })

    test('补间结束后内联样式仍在', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)
        harness.animationCalls[0]!.play()
        harness.animationCalls[0]!.complete()

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.4)
        expect(harness.element('node-1').removeStyle).not.toHaveBeenCalled()
        expect(harness.animationCalls[0]!.options.complete).toBeUndefined()
    })

    test('同一属性重新声明时从当前插值接续，同元素其他属性独立补间', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.2, width: 40 } }), MOTION)
        harness.animationCalls[0]!.play()
        harness.animationCalls[1]!.play()
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.6)

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.8, width: 40 } }), MOTION)

        expect(harness.animationCalls[0]!.stopped).toBe(true)
        expect(harness.animationCalls[1]!.stopped).toBe(false)
        expect(harness.element('node-1').removeStyle).not.toHaveBeenCalled()
        expect(harness.animationCalls).toHaveLength(3)
        expect(harness.animationCalls[2]).toMatchObject({ name: 'opacity', value: 0.8, startValue: 0.6 })
    })

    test('旧临时动画结束时不会清掉新声明的内联样式', () => {
        renderer.animateElementStyle(targets({ 'node-1': { opacity: 0.7 } }), { durationMs: 50 })
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.3 } }))

        harness.element('node-1').finishTemporary()

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.3)
        expect(harness.element('node-1').removeStyle).not.toHaveBeenCalled()
    })
})

describe('旧入口扰动内联样式后的不变量', () => {
    test('临时动画自然结束后，声明值不被动画终值顶掉', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.3 } }))
        renderer.animateElementStyle(targets({ 'node-1': { opacity: 0.9 } }), { durationMs: 90 })
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.6) // 动画运行中临时值优先

        harness.element('node-1').finishTemporary()

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.3)
    })

    test('位置动画停掉临时动画后，声明值立刻重新撑住', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.2, 'border-width': 6 } }))
        renderer.animateElementStyle(targets({ 'node-1': { opacity: 0.9 } }), { durationMs: 90 })
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.55)

        renderer.animateNodePosition('node-1', { x: 0, y: 0 }, { x: 10, y: 10 }, 100)

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.2)
        expect(harness.element('node-1').bypass.get('border-width')).toBe(6)
    })

    test('位置动画停掉声明补间后，停在声明值而非中间值', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.7)

        renderer.animateNodePosition('node-1', { x: 0, y: 0 }, { x: 10, y: 10 }, 100)

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.4)
    })

    test('停掉临时动画时清掉没有声明撑住的内联样式', () => {
        renderer.animateElementStyle(targets({ 'node-1': { width: 40 } }), { durationMs: 90 })
        expect(harness.element('node-1').bypass.get('width')).toBe(25)

        renderer.stopNodeAnimation('node-1')

        expect(harness.element('node-1').bypass.has('width')).toBe(false)
    })

    test('临时动画被停掉后撤销声明，内联样式仍被移除', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.3 } }))
        renderer.animateElementStyle(targets({ 'node-1': { opacity: 0.9 } }), { durationMs: 90 })
        renderer.stopNodeAnimation('node-1')

        renderer.declareStyles('tool-a', new Map())

        expect(harness.element('node-1').removeStyle).toHaveBeenCalledWith('opacity')
        expect(harness.element('node-1').bypass.has('opacity')).toBe(false)
    })

    test('撤销时临时动画仍在跑，内联样式立即移除且结束后不复活', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.3 } }))
        renderer.animateElementStyle(targets({ 'node-1': { opacity: 0.9 } }), { durationMs: 90 })

        renderer.declareStyles('tool-a', new Map())

        expect(harness.element('node-1').bypass.has('opacity')).toBe(false)

        harness.element('node-1').finishTemporary()

        expect(harness.element('node-1').bypass.has('opacity')).toBe(false)
    })
})

describe('重放与修剪', () => {
    test('整图重建后声明仍在，重放无过渡', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)
        harness.animationCalls[0]!.complete()

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(harness.element('node-1').style).toHaveBeenCalledWith('opacity', 0.4)
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.4)
        expect(harness.animationCalls).toHaveLength(1)
    })

    test('重放按声明顺序进行，后声明的属性覆盖先声明的', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5, width: 20 } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { opacity: 0.2 } }))

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(harness.element('node-1').style.mock.calls).toEqual([
            ['opacity', 0.5],
            ['width', 20],
            ['opacity', 0.2],
        ])
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.2)
    })

    test('修剪声明表中已不在当前图的元素 ID', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 }, 'node-2': { width: 40 } }))
        renderer.syncFromGraphData(buildGraph(['node-1']))
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(harness.element('node-2').style).not.toHaveBeenCalled()
        expect(harness.element('node-2').bypass.size).toBe(0)
    })
})

describe('次序变换与元素恢复', () => {
    test('跨 owner 撤销带 motion：从当前渲染值过渡到露出的上一个声明', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { opacity: 0.2 } }))

        renderer.declareStyles('tool-b', new Map(), MOTION)

        expect(harness.animationCalls).toHaveLength(1)
        expect(harness.animationCalls[0]).toMatchObject({ name: 'opacity', value: 0.5, startValue: 0.2 })
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.35)
    })

    test('同一 owner 重新声明后变为最后声明，覆盖先前在它之后的 owner 且重放同样生效', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { opacity: 0.2 } }))
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.2)

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.5)

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.5)
    })

    test('声明时元素不在图中，元素出现后按声明重放', () => {
        renderer.declareStyles('tool-a', targets({ 'node-late': { opacity: 0.4 } }))
        expect(harness.element('node-late').length).toBe(0)

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-late']))

        expect(harness.element('node-late').bypass.get('opacity')).toBe(0.4)
    })

    test('声明补间被旧入口 stopNodeAnimation 停掉后，句柄丢弃且声明值撑住', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.7)

        renderer.stopNodeAnimation('node-1')

        expect(harness.animationCalls[0]!.stopped).toBe(true)
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.4)

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.6 } }))
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.6)
    })
})

describe('静默边界', () => {
    test('未挂载时不抛错、不写入', () => {
        renderer.destroy()

        expect(() => {
            renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }), MOTION)
        }).not.toThrow()
        expect(harness.animationCalls).toHaveLength(0)
        expect(harness.element('node-1').style).not.toHaveBeenCalled()
    })

    test('元素不在当前图中时静默', () => {
        expect(() => {
            renderer.declareStyles('tool-a', targets({ missing: { opacity: 0.5 } }), MOTION)
        }).not.toThrow()
        expect(harness.animationCalls).toHaveLength(0)
        expect(harness.fakeCy.getElementById).toHaveBeenCalledWith('missing')
    })
})
