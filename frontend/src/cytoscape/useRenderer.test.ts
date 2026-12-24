/**
 * useRenderer 样式声明机制单元测试。
 *
 * @remarks
 * jsdom 下不挂载真实 Cytoscape，以可控假实例替换 cytoscape 模块，
 * 断言内联样式写入、逐属性补间句柄与图同步后的重放。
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

    interface FakeElement {
        length: number
        bypass: Map<string, number | string>
        style: ReturnType<typeof vi.fn>
        removeStyle: ReturnType<typeof vi.fn>
        position: ReturnType<typeof vi.fn>
        animation: ReturnType<typeof vi.fn>
        id: ReturnType<typeof vi.fn>
        data: ReturnType<typeof vi.fn>
        remove: ReturnType<typeof vi.fn>
        classes: ReturnType<typeof vi.fn>
        move: ReturnType<typeof vi.fn>
        visible: ReturnType<typeof vi.fn>
        isNode: ReturnType<typeof vi.fn>
        renderedPosition: ReturnType<typeof vi.fn>
        renderedMidpoint: ReturnType<typeof vi.fn>
        effectiveOpacity: ReturnType<typeof vi.fn>
    }

    type FakeElementData = Record<string, unknown> & { id: string }

    type FakeElementDefinition = {
        data: FakeElementData
        position?: { x: number; y: number }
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

    const READ_STYLES: StyleValues = {
        'font-size': '14px',
        'line-height': '1.5',
        'font-family': 'sans-serif',
        'font-weight': '400',
        color: '#1e2939',
        'text-opacity': '0.75',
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
    const elementData = new Map<string, FakeElementData>()
    const elementPositions = new Map<string, { x: number; y: number }>()
    const elementClasses = new Map<string, string[]>()
    const animationCalls: AnimationCall[] = []
    const emptyElement = { length: 0 } as FakeElement

    function findElement(id: string): FakeElement {
        return elements.get(id) ?? emptyElement
    }

    function readData(id: string, key: string): unknown {
        return elementData.get(id)?.[key]
    }

    function createElement(
        id: string,
        data: FakeElementData = { id },
        position?: { x: number; y: number },
    ): FakeElement {
        const bypass = new Map<string, number | string>()
        elementData.set(id, data)
        elementPositions.set(id, position ? { ...position } : { x: 0, y: 0 })
        elementClasses.set(id, [])

        // 动画首帧写到中间值；起点在动画创建时捕获，与真实库一致
        function writeMid(call: AnimationCall): void {
            const from = Number(call.startValue ?? BASE[call.name])
            const to = Number(call.value)
            bypass.set(call.name, Number.isFinite(from) && Number.isFinite(to) ? (from + to) / 2 : call.value)
        }

        const element: FakeElement = {
            length: 1,
            bypass,
            style: vi.fn((name: string | StyleValues, value?: number | string) => {
                if (typeof name === 'object') {
                    for (const [key, val] of Object.entries(name)) {
                        bypass.set(key, val)
                    }
                    return
                }
                if (value === undefined) {
                    return READ_STYLES[name]
                }
                bypass.set(name, value)
            }),
            removeStyle: vi.fn((names: string) => {
                for (const name of names.split(' ')) {
                    bypass.delete(name)
                }
            }),
            position: vi.fn((next?: { x: number; y: number }) => {
                if (next === undefined) {
                    const stored = elementPositions.get(id) ?? { x: 0, y: 0 }
                    return { ...stored }
                }
                elementPositions.set(id, { x: next.x, y: next.y })
            }),
            animation: vi.fn(),
            id: vi.fn(() => id),
            data: vi.fn((name?: string | Record<string, unknown>, value?: unknown) => {
                const record = elementData.get(id)
                if (!record) return undefined
                if (typeof name === 'object' && name !== null) {
                    for (const [key, val] of Object.entries(name)) {
                        record[key] = val
                    }
                    return undefined
                }
                if (name === undefined) return record
                if (value === undefined) return record[name]
                record[name] = value
                return undefined
            }),
            remove: vi.fn(() => {
                elements.delete(id)
                elementData.delete(id)
            }),
            classes: vi.fn((next?: string | string[]) => {
                if (next === undefined) {
                    return [...(elementClasses.get(id) ?? [])]
                }
                const list = typeof next === 'string' ? next.split(/\s+/).filter(Boolean) : [...next]
                elementClasses.set(id, list)
            }),
            move: vi.fn((location?: { source?: string; target?: string }) => {
                const record = elementData.get(id)
                if (!record || !location) return
                if (location.source !== undefined) record.source = location.source
                if (location.target !== undefined) record.target = location.target
            }),
            visible: vi.fn(() => true),
            isNode: vi.fn(() => !('source' in (elementData.get(id) ?? {}))),
            renderedPosition: vi.fn(() => ({ x: 0, y: 0 })),
            renderedMidpoint: vi.fn(() => ({ x: 0, y: 0 })),
            effectiveOpacity: vi.fn(() => 1),
        }

        element.animation.mockImplementation((options: Record<string, unknown>) => {
            const style = options.style as StyleValues
            const name = Object.keys(style)[0]!
            const value = style[name]!
            const startValue = bypass.get(name) ?? BASE[name]
            const call: AnimationCall = {
                id,
                name,
                value,
                startValue,
                options,
                stopped: false,
                play: () => writeMid(call),
                complete: () => {
                    if (call.stopped) return
                    bypass.set(name, value)
                    ;(options.complete as (() => void) | undefined)?.()
                },
            }
            animationCalls.push(call)
            return {
                play: vi.fn(() => call.play()),
                stop: vi.fn(() => {
                    call.stopped = true
                }),
            }
        })

        elements.set(id, element)
        return element
    }

    const eventHandlers = new Map<string, Set<() => void>>()

    const fakeCy = {
        elements: vi.fn(() => ({
            forEach: (callback: (element: FakeElement) => void) => {
                for (const element of elements.values()) {
                    callback(element)
                }
            },
        })),
        getElementById: vi.fn(findElement),
        add: vi.fn(
            (
                eles:
                    | { nodes?: FakeElementDefinition[]; edges?: FakeElementDefinition[] }
                    | FakeElementDefinition
                    | FakeElementDefinition[],
            ) => {
                const list: FakeElementDefinition[] = Array.isArray(eles)
                    ? eles
                    : eles && typeof eles === 'object' && ('nodes' in eles || 'edges' in eles)
                      ? [...(eles.nodes ?? []), ...(eles.edges ?? [])]
                      : [eles as FakeElementDefinition]
                for (const def of list) {
                    const id = def.data.id
                    if (elements.has(id)) continue
                    createElement(id, { ...def.data }, def.position)
                }
            },
        ),
        startBatch: vi.fn(),
        endBatch: vi.fn(),
        json: vi.fn(
            (config: { elements: { nodes: { data: FakeElementData }[]; edges: { data: FakeElementData }[] } }) => {
                // 真实库对同 ID 元素原地更新：保留实例与动画，只新增 / 移除元素
                const nextData = new Map<string, FakeElementData>()
                for (const node of config.elements.nodes) {
                    nextData.set(node.data.id, node.data)
                }
                for (const edge of config.elements.edges) {
                    nextData.set(edge.data.id, edge.data)
                }

                for (const id of elements.keys()) {
                    if (!nextData.has(id)) {
                        elements.delete(id)
                        elementData.delete(id)
                    }
                }
                for (const [id, data] of nextData) {
                    if (elements.has(id)) {
                        elementData.set(id, { ...elementData.get(id), ...data })
                    } else {
                        createElement(id, data)
                    }
                }
            },
        ),
        resize: vi.fn(),
        style: vi.fn(() => ({ properties: PROPERTIES })),
        pan: vi.fn(() => ({ x: 40, y: 20 })),
        zoom: vi.fn(() => 2),
        on: vi.fn((events: string, handler: () => void) => {
            const listeners = eventHandlers.get(events) ?? new Set<() => void>()
            listeners.add(handler)
            eventHandlers.set(events, listeners)
        }),
        off: vi.fn((events: string, handler?: () => void) => {
            const listeners = eventHandlers.get(events)
            if (!listeners) return
            if (handler) {
                listeners.delete(handler)
            } else {
                listeners.clear()
            }
            if (listeners.size === 0) eventHandlers.delete(events)
        }),
        emit(event: string) {
            const matched: Array<() => void> = []
            for (const [events, listeners] of eventHandlers) {
                if (!events.split(' ').includes(event)) continue
                matched.push(...listeners)
            }
            for (const listener of matched) listener()
        },
        cyCanvas: vi.fn(() => ({
            getCanvas: () => ({ style: {} as Record<string, string>, getContext: () => null }),
            resetTransform: vi.fn(),
            clear: vi.fn(),
            setTransform: vi.fn(),
        })),
        destroy: vi.fn(),
    }

    const cytoscapeMock = vi.fn(() => fakeCy)

    function reset(): void {
        vi.clearAllMocks()
        animationCalls.length = 0
        elements.clear()
        elementData.clear()
        eventHandlers.clear()
        for (const id of DEFAULT_IDS) {
            createElement(id)
        }
    }

    return {
        fakeCy,
        cytoscapeMock,
        animationCalls,
        reset,
        element: findElement,
        readData,
    }
})

vi.mock('cytoscape', () => ({
    default: Object.assign(harness.cytoscapeMock, { use: vi.fn() }),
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

/** 元素 data 的对象写入调用（排除 label_overlay 等对 data 的读取调用）。 */
function dataWrites(element: ReturnType<typeof harness.element>): unknown[][] {
    return element.data.mock.calls.filter((call) => {
        const name: unknown = call[0]
        return typeof name === 'object' && name !== null
    })
}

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

        expect(harness.element('node-1').style).toHaveBeenCalledWith({ opacity: 0.5 })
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

        expect(harness.element('node-1').style).toHaveBeenCalledWith({ opacity: 0.8 })
        expect(harness.animationCalls).toHaveLength(1)
        expect(harness.animationCalls[0]!.stopped).toBe(true)
    })

    test('不可插值属性立刻写入，不参与补间', () => {
        renderer.declareStyles(
            'tool-a',
            targets({ 'node-1': { 'line-style': 'dashed', events: 'no', opacity: 0.4 } }),
            MOTION,
        )

        expect(harness.element('node-1').style).toHaveBeenCalledWith({ 'line-style': 'dashed', events: 'no' })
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

        expect(harness.element('node-1').style).toHaveBeenCalledWith({ 'background-clip': 'node' })
        expect(harness.animationCalls).toHaveLength(0)
    })

    test('补间结束后内联样式仍在', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)
        harness.animationCalls[0]!.play()
        harness.animationCalls[0]!.complete()

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.4)
        expect(harness.element('node-1').removeStyle).not.toHaveBeenCalled()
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
})

describe('重放与修剪', () => {
    test('图同步后声明仍在，已写入元素不重复重放', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.4 } }), MOTION)
        harness.animationCalls[0]!.complete()
        harness.element('node-1').style.mockClear()

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(harness.element('node-1').style).not.toHaveBeenCalled()
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.4)
        expect(harness.animationCalls).toHaveLength(1)
    })

    test('按声明顺序合并有效样式：后声明覆盖先声明，同步不重复写入', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5, width: 20 } }))
        renderer.declareStyles('tool-b', targets({ 'node-1': { opacity: 0.2 } }))
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.2)
        expect(harness.element('node-1').bypass.get('width')).toBe(20)
        harness.element('node-1').style.mockClear()

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(harness.element('node-1').style).not.toHaveBeenCalled()
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.2)
        expect(harness.element('node-1').bypass.get('width')).toBe(20)
    })

    test('元素首次出现后只补写一次，后续同步不重复写', () => {
        renderer.declareStyles('tool-a', targets({ 'node-late': { opacity: 0.4 } }))
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-late']))
        expect(harness.element('node-late').bypass.get('opacity')).toBe(0.4)

        harness.element('node-late').style.mockClear()
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-late']))

        expect(harness.element('node-late').style).not.toHaveBeenCalled()
    })

    test('修剪声明表中已不在当前图的元素 ID', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 }, 'node-2': { width: 40 } }))
        renderer.syncFromGraphData(buildGraph(['node-1']))
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(harness.element('node-2').style).not.toHaveBeenCalled()
        expect(harness.element('node-2').bypass.size).toBe(0)
    })

    test('修剪时停掉已移除元素的声明补间句柄', () => {
        renderer.declareStyles('tool-a', targets({ 'node-2': { opacity: 0.4 } }), MOTION)
        const animation = harness.animationCalls[0]!
        expect(animation.stopped).toBe(false)

        renderer.syncFromGraphData(buildGraph(['node-1']))

        expect(animation.stopped).toBe(true)
    })
})

describe('同步时的存活补间', () => {
    test('运动中的声明补间经过图同步后仍在跑，同属性重新声明先停旧动画并以新值为终态', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.2 } }), { durationMs: 600, easing: 'linear' })
        const oldAnimation = harness.animationCalls[0]!
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.6)

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(oldAnimation.stopped).toBe(false)
        expect(harness.element('node-1').style).not.toHaveBeenCalled()

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.8 } }), { durationMs: 200, easing: 'linear' })

        expect(oldAnimation.stopped).toBe(true)
        expect(harness.animationCalls).toHaveLength(2)
        expect(harness.animationCalls[1]).toMatchObject({ name: 'opacity', value: 0.8, startValue: 0.6 })

        harness.animationCalls[1]!.complete()
        oldAnimation.complete()

        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.8)
    })

    test('重放跳过存活补间的属性，也不写入无声明的新元素', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.2 } }), { durationMs: 600, easing: 'linear' })
        renderer.declareStyles('tool-b', targets({ 'node-2': { width: 40 } }))
        harness.element('node-1').style.mockClear()
        harness.element('node-2').style.mockClear()

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2', 'node-new']))

        expect(harness.element('node-1').style).not.toHaveBeenCalled()
        expect(harness.element('node-2').style).not.toHaveBeenCalled()
        expect(harness.element('node-2').bypass.get('width')).toBe(40)
        expect(harness.element('node-new').style).not.toHaveBeenCalled()
        expect(harness.animationCalls[0]!.stopped).toBe(false)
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

    test('声明中仅个别元素的值变化时，只写入变化元素', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { width: 10 }, 'node-2': { width: 20 } }))
        harness.element('node-1').style.mockClear()
        harness.element('node-2').style.mockClear()

        renderer.declareStyles('tool-a', targets({ 'node-1': { width: 10 }, 'node-2': { width: 30 } }))

        expect(harness.element('node-1').style).not.toHaveBeenCalled()
        expect(harness.element('node-2').style).toHaveBeenCalledWith({ width: 30 })
    })

    test('同一 owner 重复声明相同样式不重写元素', () => {
        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))
        harness.element('node-1').style.mockClear()

        renderer.declareStyles('tool-a', targets({ 'node-1': { opacity: 0.5 } }))

        expect(harness.element('node-1').style).not.toHaveBeenCalled()
        expect(harness.element('node-1').bypass.get('opacity')).toBe(0.5)
    })

    test('声明时元素不在图中，元素出现后按声明重放', () => {
        renderer.declareStyles('tool-a', targets({ 'node-late': { opacity: 0.4 } }))
        expect(harness.element('node-late').length).toBe(0)

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-late']))

        expect(harness.element('node-late').bypass.get('opacity')).toBe(0.4)
    })
})

describe('增量同步投影', () => {
    test('无变化时再次同步不写元素、不调 resize', () => {
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))
        const el1 = harness.element('node-1')
        const el2 = harness.element('node-2')
        el1.position.mockClear()
        el2.position.mockClear()
        el1.data.mockClear()
        el2.data.mockClear()
        el1.classes.mockClear()
        el2.classes.mockClear()
        harness.fakeCy.add.mockClear()
        harness.fakeCy.resize.mockClear()

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))

        expect(el1.position).not.toHaveBeenCalled()
        expect(el2.position).not.toHaveBeenCalled()
        expect(dataWrites(el1)).toEqual([])
        expect(dataWrites(el2)).toEqual([])
        expect(el1.classes).not.toHaveBeenCalled()
        expect(el2.classes).not.toHaveBeenCalled()
        expect(harness.fakeCy.add).not.toHaveBeenCalled()
        expect(harness.fakeCy.resize).not.toHaveBeenCalled()
    })

    test('仅位置变化的节点写 position，其余元素不动', () => {
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))
        const el1 = harness.element('node-1')
        const el2 = harness.element('node-2')
        el1.position.mockClear()
        el2.position.mockClear()
        el1.data.mockClear()
        el2.data.mockClear()

        const after = buildGraph(['node-1', 'node-2'])
        after.nodes[0]!.position = { x: 30, y: 40 }
        renderer.syncFromGraphData(after)

        expect(el1.position).toHaveBeenCalledWith({ x: 30, y: 40 })
        expect(el2.position).not.toHaveBeenCalled()
        expect(dataWrites(el1)).toEqual([])
        expect(dataWrites(el2)).toEqual([])
    })

    test('仅标签变化时 data 只传变化字段', () => {
        renderer.syncFromGraphData(buildGraph(['node-1', 'node-2']))
        const el1 = harness.element('node-1')
        const el2 = harness.element('node-2')
        el1.data.mockClear()
        el2.data.mockClear()
        el1.position.mockClear()
        el2.position.mockClear()

        const after = buildGraph(['node-1', 'node-2'])
        after.nodes[0]!.label = '新标签'
        renderer.syncFromGraphData(after)

        expect(dataWrites(el1)).toEqual([[{ label: '新标签' }]])
        expect(dataWrites(el2)).toEqual([])
        expect(el1.position).not.toHaveBeenCalled()
        expect(harness.readData('node-1', 'label')).toBe('新标签')
    })

    test('新增与删除元素走 add / remove，并包在一次 batch 内', () => {
        renderer.syncFromGraphData(buildGraph(['node-1']))
        harness.fakeCy.add.mockClear()
        harness.fakeCy.startBatch.mockClear()
        harness.fakeCy.endBatch.mockClear()

        renderer.syncFromGraphData(buildGraph(['node-1', 'node-late']))
        expect(harness.fakeCy.add).toHaveBeenCalled()
        expect(harness.element('node-late').length).toBe(1)
        expect(harness.fakeCy.startBatch).toHaveBeenCalled()
        expect(harness.fakeCy.endBatch).toHaveBeenCalled()

        renderer.syncFromGraphData(buildGraph(['node-1']))
        expect(harness.element('node-late').length).toBe(0)
    })
})

describe('位置原语', () => {
    test('setNodePosition 写节点的视觉位置', () => {
        renderer.setNodePosition('node-1', { x: 30, y: 40 })

        expect(harness.element('node-1').position).toHaveBeenCalledWith({ x: 30, y: 40 })
    })

    test('元素不在当前图中时静默', () => {
        expect(() => renderer.setNodePosition('missing', { x: 0, y: 0 })).not.toThrow()

        expect(harness.fakeCy.getElementById).toHaveBeenCalledWith('missing')
    })

    test('未挂载时静默', () => {
        renderer.destroy()

        expect(() => renderer.setNodePosition('node-1', { x: 0, y: 0 })).not.toThrow()
    })
})

describe('视口换算与变化订阅', () => {
    test('toModelPosition 与 toRenderedPosition 互为逆变换', () => {
        expect(renderer.toModelPosition({ x: 300, y: 220 })).toEqual({ x: 130, y: 100 })
        expect(renderer.toRenderedPosition({ x: 130, y: 100 })).toEqual({ x: 300, y: 220 })
    })

    test('onViewportChange 绑定 pan zoom resize，退订时解绑同一回调', () => {
        const listener = vi.fn()

        const off = renderer.onViewportChange(listener)

        const call = harness.fakeCy.on.mock.calls.find(([events]) => events === 'pan zoom resize')
        expect(call).toBeDefined()
        const handler = call![1] as () => void
        handler()
        expect(listener).toHaveBeenCalledTimes(1)

        off()
        expect(harness.fakeCy.off).toHaveBeenCalledWith('pan zoom resize', handler)
    })

    test('未挂载时 onViewportChange 返回安全的空退订', () => {
        renderer.destroy()

        const off = renderer.onViewportChange(() => {})

        expect(() => off()).not.toThrow()
        expect(renderer.toRenderedPosition({ x: 1, y: 2 })).toEqual({ x: 1, y: 2 })
    })
})

describe('挂载与容器重绑', () => {
    test('destroy 后传入新容器 ref 重挂载：返回同一单例并以新容器创建实例', () => {
        const nextContainer = document.createElement('div')
        renderer.destroy()
        harness.cytoscapeMock.mockClear()
        harness.fakeCy.cyCanvas.mockClear()

        const rebound = useRenderer(ref(nextContainer))

        expect(rebound).toBe(renderer)
        rebound.mount()
        expect(harness.cytoscapeMock).toHaveBeenLastCalledWith(expect.objectContaining({ container: nextContainer }))
        expect(harness.fakeCy.cyCanvas).toHaveBeenCalledTimes(1)
    })

    test('直接二次 mount：销毁旧实例并重新创建画布', () => {
        renderer.mount()

        expect(harness.cytoscapeMock).toHaveBeenCalledTimes(2)
        expect(harness.fakeCy.destroy).toHaveBeenCalledTimes(1)
        expect(harness.fakeCy.cyCanvas).toHaveBeenCalledTimes(2)
    })

    test('mount 可显式指定容器并重绑后续挂载', () => {
        const explicit = document.createElement('div')
        renderer.destroy()
        harness.cytoscapeMock.mockClear()

        renderer.mount(explicit)
        expect(harness.cytoscapeMock).toHaveBeenLastCalledWith(expect.objectContaining({ container: explicit }))

        harness.cytoscapeMock.mockClear()
        renderer.destroy()
        renderer.mount()
        expect(harness.cytoscapeMock).toHaveBeenLastCalledWith(expect.objectContaining({ container: explicit }))
    })

    test('挂载时 ref 为空静默返回；ref 就位后再 mount 可正常创建画布', () => {
        const lateContainer = ref<HTMLElement | null>(null)
        renderer.destroy()
        harness.cytoscapeMock.mockClear()

        const rebound = useRenderer(lateContainer)
        rebound.mount()
        expect(harness.cytoscapeMock).not.toHaveBeenCalled()

        const element = document.createElement('div')
        lateContainer.value = element
        rebound.mount()
        expect(harness.cytoscapeMock).toHaveBeenCalledWith(expect.objectContaining({ container: element }))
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

describe('公式标签浮层生命周期', () => {
    test('mount 订阅浮层事件，destroy 解绑同一 handler', () => {
        const onCall = harness.fakeCy.on.mock.calls.find(
            ([events]) => typeof events === 'string' && events.includes('pan') && events.includes('position'),
        )
        expect(onCall).toBeDefined()
        const events = onCall![0] as string
        const handler = onCall![1] as () => void

        renderer.destroy()

        expect(harness.fakeCy.off).toHaveBeenCalledWith(events, handler)
    })

    test('syncFromGraphData 同步公式标签到 DOM，destroy 清理', () => {
        const graph = buildGraph(['node-1'])
        graph.nodes[0]!.label = '公式 $E=mc^2$'

        renderer.syncFromGraphData(graph)
        harness.fakeCy.emit('render')

        const root = document.body.querySelector<HTMLDivElement>('div')
        expect(root).not.toBeNull()
        expect(root!.textContent).toContain('公式')
        expect(root!.children).toHaveLength(1)

        renderer.destroy()

        expect(document.body.children).toHaveLength(0)
    })

    test('公式标签切回普通标签后覆盖旧 labelHtml 并移除浮层', () => {
        const graph = buildGraph(['node-1'])
        graph.nodes[0]!.label = '公式 $E=mc^2$'
        renderer.syncFromGraphData(graph)
        harness.fakeCy.emit('render')
        expect(harness.readData('node-1', 'labelHtml')).toContain('katex')
        expect(document.body.children).toHaveLength(1)

        graph.nodes[0]!.label = '普通标签'
        renderer.syncFromGraphData(graph)
        harness.fakeCy.emit('render')

        expect(harness.readData('node-1', 'label')).toBe('普通标签')
        expect(harness.readData('node-1', 'labelHtml')).toBe('')
        expect(document.body.children).toHaveLength(0)
    })
})
