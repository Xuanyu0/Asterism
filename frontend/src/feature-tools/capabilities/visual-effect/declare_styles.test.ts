/**
 * 语义效果族入口到渲染层声明的映射单测。
 *
 * @remarks
 * 拦截 useRenderer，只断言 declareStyles 收到的 owner、完整元素集合、属性值与动效参数。
 */

import {
    declarePlaceholderStyle,
    declareCandidateStyle,
    declareSelectedStyle,
    declareFocusStyle,
    declarePickedStyle,
    declareWarningStyle,
    declareGraphSizeTransition,
    clearGraphSizeTransition,
} from './declare_styles'
import {
    CANVAS_CANDIDATE_OUTLINE_OPACITY,
    CANVAS_SELECTED_OUTLINE_OPACITY,
    GRAPH_SIZE_TRANSITION_MOTION,
    VISUAL_EFFECTS,
} from './effect_definitions'
import { CANVAS_NODE_TEXT_OPACITY } from '@/cytoscape/cy_style'

import type { GraphData } from '@my-project/graph-engine'
import type { PlaceholderVariant } from './effect_definitions'

const { mockDeclareStyles, mockBuildGraphDataSizeStyles } = vi.hoisted(() => ({
    mockDeclareStyles: vi.fn(),
    mockBuildGraphDataSizeStyles: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ declareStyles: mockDeclareStyles }),
}))

vi.mock('@/cytoscape/utils/mapper-utils/size_styles', () => ({
    buildGraphDataSizeStyles: mockBuildGraphDataSizeStyles,
}))

type Declaration = [
    string,
    Map<string, Readonly<Record<string, number | string>>>,
    { durationMs: number; easing: string } | undefined,
]

function lastDeclaration(): Declaration {
    expect(mockDeclareStyles).toHaveBeenCalledTimes(1)
    return mockDeclareStyles.mock.calls[0]! as Declaration
}

beforeEach(() => {
    vi.clearAllMocks()
})

describe('各族入口把变体翻译成属性值', () => {
    test('占位半透明', () => {
        declarePlaceholderStyle('add-node', ['n1', 'n2'], 'translucent')

        const [owner, targets, motion] = lastDeclaration()
        expect(owner).toBe('add-node')
        expect([...targets]).toEqual([
            ['n1', { opacity: 0.5, events: 'no' }],
            ['n2', { opacity: 0.5, events: 'no' }],
        ])
        expect(motion).toEqual({ durationMs: 90, easing: 'linear' })
    })

    test('占位隐形把 events 属性交给渲染层', () => {
        declarePlaceholderStyle('add-edge-growth', ['endpoint'], 'invisible')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['endpoint', { opacity: 0, events: 'no' }]])
        expect(motion).toEqual({ durationMs: 90, easing: 'linear' })
    })

    test('候选悬停节点', () => {
        declareCandidateStyle('add-edge-candidate', ['n1'], 'node')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-opacity': CANVAS_CANDIDATE_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': 16,
                },
            ],
        ])
        expect(motion).toEqual({ durationMs: 90, easing: 'ease-out' })
    })

    test('候选清除态回到基础边框', () => {
        declareCandidateStyle('add-edge-candidate', ['n1'], 'node-clear')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#3b82f6',
                    'outline-width': 0,
                    'outline-opacity': CANVAS_CANDIDATE_OUTLINE_OPACITY,
                    'outline-offset': 16,
                },
            ],
        ])
    })

    test('已选普通节点', () => {
        declareSelectedStyle('selection', ['n1'], 'node')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#10b981',
                    'outline-width': 3,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': 0,
                },
            ],
        ])
        expect(motion).toEqual({ durationMs: 90, easing: 'ease-out' })
    })

    test('已选普通边', () => {
        declareSelectedStyle('selection', ['e1'], 'edge')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['e1', { 'line-color': '#10b981', width: 4, 'target-arrow-color': '#10b981' }]])
    })

    test('已选起点', () => {
        declareSelectedStyle('add-edge-source', ['n1'], 'source')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('已选节点清除态', () => {
        declareSelectedStyle('delete', ['n1'], 'node-clear')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#f87171',
                    'outline-width': 0,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('已选边清除态回落到基础边色', () => {
        declareSelectedStyle('delete', ['e1'], 'edge-clear')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['e1', { 'line-color': '#ccc', 'target-arrow-color': '#ccc' }]])
    })

    test('聚焦标签', () => {
        declareFocusStyle('hover', ['n1'], 'label')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { 'text-opacity': 1 }]])
        expect(motion).toEqual(VISUAL_EFFECTS.focus.motion)
    })

    test('聚焦标签清除态回到基础标签透明度', () => {
        declareFocusStyle('hover', ['n1'], 'label-clear')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { 'text-opacity': CANVAS_NODE_TEXT_OPACITY }]])
    })

    test('聚焦定位提示节点', () => {
        declareFocusStyle('navigation', ['n1'], 'locate-node')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            ['n1', { 'overlay-color': '#3b82f6', 'overlay-opacity': 0.25, 'overlay-padding': 10 }],
        ])
    })

    test('聚焦定位提示边', () => {
        declareFocusStyle('navigation', ['e1'], 'locate-edge')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['e1', { 'line-color': '#3b82f6', width: 4, 'target-arrow-color': '#3b82f6' }]])
    })

    test('拾取节点', () => {
        declarePickedStyle('move', ['n1'], 'node')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { opacity: 0.6 }]])
        expect(motion).toEqual({ durationMs: 90, easing: 'linear' })
    })

    test('拾取清除态回到不透明', () => {
        declarePickedStyle('move', ['n1'], 'node-clear')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { opacity: 1 }]])
    })

    test('碰撞警示只改边框色', () => {
        declareWarningStyle('add-node-collision', ['n1'], 'node', { motion: false })

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { 'border-color': '#f87171' }]])
        expect(motion).toBeUndefined()
    })
})

describe('声明语义与动效', () => {
    test('空元素集合交给渲染层空声明', () => {
        declarePlaceholderStyle('add-node', [], 'translucent')

        const [, targets] = lastDeclaration()
        expect(targets.size).toBe(0)
    })

    test('options.motion 为 false 时不传动效', () => {
        const entries = [
            () => declarePlaceholderStyle('owner', ['n1'], 'translucent', { motion: false }),
            () => declareCandidateStyle('owner', ['n1'], 'node', { motion: false }),
            () => declareSelectedStyle('owner', ['n1'], 'node', { motion: false }),
            () => declareFocusStyle('owner', ['n1'], 'label', { motion: false }),
            () => declarePickedStyle('owner', ['n1'], 'node', { motion: false }),
            () => declareWarningStyle('owner', ['n1'], 'node', { motion: false }),
        ]

        for (const declare of entries) {
            vi.clearAllMocks()
            declare()
            expect(lastDeclaration()[2]).toBeUndefined()
        }
    })

    test('缺省 motion 时使用该族定义的动效', () => {
        const entries = [
            [() => declarePlaceholderStyle('owner', ['n1'], 'translucent'), VISUAL_EFFECTS.placeholder.motion],
            [() => declareCandidateStyle('owner', ['n1'], 'node'), VISUAL_EFFECTS.candidate.motion],
            [() => declareSelectedStyle('owner', ['n1'], 'node'), VISUAL_EFFECTS.selected.motion],
            [() => declareFocusStyle('owner', ['n1'], 'label'), VISUAL_EFFECTS.focus.motion],
            [() => declarePickedStyle('owner', ['n1'], 'node'), VISUAL_EFFECTS.picked.motion],
            [() => declareWarningStyle('owner', ['n1'], 'node'), VISUAL_EFFECTS.warning.motion],
        ] as const

        for (const [declare, expected] of entries) {
            vi.clearAllMocks()
            declare()
            expect(lastDeclaration()[2]).toEqual(expected)
        }
    })
})

describe('已选族危险修饰', () => {
    test('节点危险样式整体替换变体样式', () => {
        declareSelectedStyle('delete', ['n1'], 'node', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#f87171',
                    'outline-width': 4,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('边危险样式只含线色与箭头色，不带 width', () => {
        declareSelectedStyle('delete', ['e1'], 'edge', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['e1', { 'line-color': '#f87171', 'target-arrow-color': '#f87171' }]])
        expect(targets.get('e1')).not.toHaveProperty('width')
    })

    test('已选起点按节点取危险样式', () => {
        declareSelectedStyle('delete', ['n1'], 'source', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#f87171',
                    'outline-width': 4,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('danger 为 false 或缺省时保留变体样式', () => {
        declareSelectedStyle('delete', ['n1'], 'node', { danger: false })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#10b981',
                    'outline-width': 3,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': 0,
                },
            ],
        ])
    })

    test('danger 与 motion 缺省可同时生效', () => {
        declareSelectedStyle('delete', ['e1'], 'edge', { danger: true })

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['e1', { 'line-color': '#f87171', 'target-arrow-color': '#f87171' }]])
        expect(motion).toEqual(VISUAL_EFFECTS.selected.motion)
    })
})

describe('尺寸过渡', () => {
    test('按目标图求尺寸并交给渲染层过渡', () => {
        const sizeStyles = new Map([['n1', { width: 40, height: 40, 'font-size': 12 }]])
        mockBuildGraphDataSizeStyles.mockReturnValue(sizeStyles)

        const graphData = { id: 'graph-1' } as GraphData
        declareGraphSizeTransition('graph-size', graphData)

        expect(mockBuildGraphDataSizeStyles).toHaveBeenCalledWith(graphData)

        const [owner, targets, motion] = lastDeclaration()
        expect(owner).toBe('graph-size')
        expect(targets).toEqual(sizeStyles)
        expect(motion).toEqual(GRAPH_SIZE_TRANSITION_MOTION)
    })

    test('motion 为 false 时立即写入尺寸', () => {
        const sizeStyles = new Map([['n1', { width: 40, height: 40, 'font-size': 12 }]])
        mockBuildGraphDataSizeStyles.mockReturnValue(sizeStyles)

        const graphData = { id: 'graph-1' } as GraphData
        declareGraphSizeTransition('move-size', graphData, { motion: false })

        const [owner, targets, motion] = lastDeclaration()
        expect(owner).toBe('move-size')
        expect(targets).toEqual(sizeStyles)
        expect(motion).toBeUndefined()
    })

    test('撤销尺寸声明交给渲染层空映射', () => {
        clearGraphSizeTransition('move-size')

        const [owner, targets, motion] = lastDeclaration()
        expect(owner).toBe('move-size')
        expect(targets.size).toBe(0)
        expect(motion).toBeUndefined()
    })
})

describe('值表封闭与危险通道', () => {
    test('只有已选族带危险修饰，且删除走描边通道', () => {
        expect(VISUAL_EFFECTS.selected.danger).toMatchObject({ kind: 'deletion', channel: 'outline' })
        expect(VISUAL_EFFECTS.selected.danger.styles).toEqual({
            node: {
                'outline-color': '#f87171',
                'outline-width': 4,
                'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                'outline-style': 'solid',
                'outline-offset': 4,
            },
            edge: {
                'line-color': '#f87171',
                'target-arrow-color': '#f87171',
            },
        })

        for (const family of [VISUAL_EFFECTS.placeholder, VISUAL_EFFECTS.candidate, VISUAL_EFFECTS.focus]) {
            expect(family).not.toHaveProperty('danger')
        }
        expect(VISUAL_EFFECTS.picked).not.toHaveProperty('danger')
        expect(VISUAL_EFFECTS.warning).not.toHaveProperty('danger')
    })

    test('各族变体齐全', () => {
        expect(Object.keys(VISUAL_EFFECTS.placeholder.variants)).toEqual(['translucent', 'invisible'])
        expect(Object.keys(VISUAL_EFFECTS.candidate.variants)).toEqual(['node', 'node-clear'])
        expect(Object.keys(VISUAL_EFFECTS.selected.variants)).toEqual([
            'node',
            'edge',
            'source',
            'node-clear',
            'edge-clear',
        ])
        expect(Object.keys(VISUAL_EFFECTS.focus.variants)).toEqual([
            'label',
            'label-clear',
            'locate-node',
            'locate-edge',
        ])
        expect(Object.keys(VISUAL_EFFECTS.picked.variants)).toEqual(['node', 'node-clear'])
        expect(Object.keys(VISUAL_EFFECTS.warning.variants)).toEqual(['node'])
    })

    test('碰撞警示只有节点变体且只改边框色', () => {
        expect(VISUAL_EFFECTS.warning.variants.node.styles).toEqual({ 'border-color': '#f87171' })
    })

    test('变体是有限联合类型，入口不接受属性值', () => {
        const variant: PlaceholderVariant = 'translucent'
        expect(variant).toBe('translucent')
    })
})

function unreachableTypeGuards(): void {
    // @ts-expect-error 变体只能是已登记的字面量
    declarePlaceholderStyle('owner', [], 'collision')
    // @ts-expect-error 入口不接受属性值，options 只收 motion 与 danger
    declarePlaceholderStyle('owner', [], 'translucent', { opacity: 0.3 })
    // @ts-expect-error motion 只接受布尔，不接受动效参数
    declarePlaceholderStyle('owner', [], 'translucent', { motion: { durationMs: 100, easing: 'linear' } })
    // @ts-expect-error 占位族没有危险修饰
    declarePlaceholderStyle('owner', [], 'translucent', { danger: true })
    // @ts-expect-error 候选族没有危险修饰
    declareCandidateStyle('owner', [], 'node', { danger: true })
    // @ts-expect-error 占位族没有节点变体
    declarePlaceholderStyle('owner', [], 'node')
    // @ts-expect-error 候选族当前只有悬停节点变体
    declareCandidateStyle('owner', [], 'edge')
    // @ts-expect-error 聚焦族没有危险修饰
    declareFocusStyle('owner', [], 'label', { danger: true })
    // @ts-expect-error 聚焦族没有定位提示的节点变体
    declareFocusStyle('owner', [], 'node')
    // @ts-expect-error 警示族只有节点变体
    declareWarningStyle('owner', [], 'edge')
    // @ts-expect-error danger 只接受布尔，不接受属性值
    declareSelectedStyle('owner', [], 'node', { danger: { 'outline-color': '#000000' } })
}

void unreachableTypeGuards
