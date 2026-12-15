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
} from './declare_styles'
import { VISUAL_EFFECTS } from './effect_definitions'

import type { PlaceholderVariant } from './effect_definitions'

const { mockDeclareStyles } = vi.hoisted(() => ({
    mockDeclareStyles: vi.fn(),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ declareStyles: mockDeclareStyles }),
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

describe('五族入口把变体翻译成属性值', () => {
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
        declarePlaceholderStyle('add-edge', ['endpoint'], 'invisible')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['endpoint', { opacity: 0, events: 'no' }]])
        expect(motion).toEqual({ durationMs: 90, easing: 'linear' })
    })

    test('候选悬停节点', () => {
        declareCandidateStyle('add-edge', ['n1'], 'node')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': 16,
                },
            ],
        ])
        expect(motion).toEqual({ durationMs: 90, easing: 'ease-out' })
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
        declareSelectedStyle('add-edge', ['n1'], 'source')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('聚焦标签', () => {
        declareFocusStyle('hover', ['n1'], 'label')

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { 'text-opacity': 1 }]])
        expect(motion).toEqual({ durationMs: 150, easing: 'ease-out' })
    })

    test('聚焦定位提示节点', () => {
        declareFocusStyle('navigation', ['n1'], 'locate-node')

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'overlay-color': '#3b82f6',
                    'overlay-opacity': 0.25,
                    'overlay-padding': 10,
                },
            ],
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
        ]

        for (const declare of entries) {
            vi.clearAllMocks()
            declare()
            expect(lastDeclaration()[2]).toBeUndefined()
        }
    })

    test('options.motion 为 true 时使用该族定义的动效', () => {
        const entries = [
            [
                () => declarePlaceholderStyle('owner', ['n1'], 'translucent', { motion: true }),
                VISUAL_EFFECTS.placeholder.motion,
            ],
            [() => declareCandidateStyle('owner', ['n1'], 'node', { motion: true }), VISUAL_EFFECTS.candidate.motion],
            [() => declareSelectedStyle('owner', ['n1'], 'node', { motion: true }), VISUAL_EFFECTS.selected.motion],
            [() => declareFocusStyle('owner', ['n1'], 'label', { motion: true }), VISUAL_EFFECTS.focus.motion],
            [() => declarePickedStyle('owner', ['n1'], 'node', { motion: true }), VISUAL_EFFECTS.picked.motion],
        ] as const

        for (const [declare, expected] of entries) {
            vi.clearAllMocks()
            declare()
            expect(lastDeclaration()[2]).toEqual(expected)
        }
    })
})

describe('危险修饰叠加', () => {
    test('占位叠加碰撞边框色', () => {
        declarePlaceholderStyle('owner', ['n1'], 'translucent', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { opacity: 0.5, events: 'no', 'border-color': '#f87171' }]])
    })

    test('候选叠加碰撞边框色', () => {
        declareCandidateStyle('owner', ['n1'], 'node', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': 16,
                    'border-color': '#f87171',
                },
            ],
        ])
    })

    test('已选节点叠加删除描边', () => {
        declareSelectedStyle('owner', ['n1'], 'node', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#f87171',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('已选边叠加删除线色与箭头色', () => {
        declareSelectedStyle('owner', ['e1'], 'edge', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['e1', { 'line-color': '#f87171', width: 4, 'target-arrow-color': '#f87171' }]])
    })

    test('已选起点按节点叠加删除描边', () => {
        declareSelectedStyle('owner', ['n1'], 'source', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#f87171',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': 4,
                },
            ],
        ])
    })

    test('拾取叠加碰撞边框色', () => {
        declarePickedStyle('owner', ['n1'], 'node', { danger: true })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { opacity: 0.6, 'border-color': '#f87171' }]])
    })

    test('danger 为 false 或缺省时不叠加', () => {
        declareSelectedStyle('owner', ['n1'], 'node', { danger: false })

        const [, targets] = lastDeclaration()
        expect([...targets]).toEqual([
            [
                'n1',
                {
                    'outline-color': '#10b981',
                    'outline-width': 3,
                    'outline-style': 'solid',
                    'outline-offset': 0,
                },
            ],
        ])
    })

    test('danger 与 motion 可同时传入', () => {
        declarePickedStyle('owner', ['n1'], 'node', { motion: true, danger: true })

        const [, targets, motion] = lastDeclaration()
        expect([...targets]).toEqual([['n1', { opacity: 0.6, 'border-color': '#f87171' }]])
        expect(motion).toEqual(VISUAL_EFFECTS.picked.motion)
    })
})

describe('值表封闭与危险通道', () => {
    test('碰撞走边框色，删除走描边，聚焦不带危险修饰', () => {
        for (const family of [VISUAL_EFFECTS.placeholder, VISUAL_EFFECTS.candidate, VISUAL_EFFECTS.picked]) {
            expect(family.danger).toMatchObject({ kind: 'collision', channel: 'border-color' })
            expect(family.danger.styles).toEqual({ node: { 'border-color': '#f87171' } })
        }

        expect(VISUAL_EFFECTS.selected.danger).toMatchObject({ kind: 'deletion', channel: 'outline' })
        expect(VISUAL_EFFECTS.selected.danger.styles).toEqual({
            node: {
                'outline-color': '#f87171',
                'outline-width': 4,
                'outline-style': 'solid',
                'outline-offset': 4,
            },
            edge: {
                'line-color': '#f87171',
                'target-arrow-color': '#f87171',
            },
        })
        expect(VISUAL_EFFECTS.focus).not.toHaveProperty('danger')
    })

    test('候选族只登记悬停节点变体，边在类型上预留', () => {
        expect(Object.keys(VISUAL_EFFECTS.candidate.variants)).toEqual(['node'])
    })

    test('已选族与聚焦族变体齐全', () => {
        expect(Object.keys(VISUAL_EFFECTS.selected.variants)).toEqual(['node', 'edge', 'source'])
        expect(Object.keys(VISUAL_EFFECTS.focus.variants)).toEqual(['label', 'locate-node', 'locate-edge'])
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
    // @ts-expect-error danger 只接受布尔，不接受属性值
    declarePlaceholderStyle('owner', [], 'translucent', { danger: { 'border-color': '#000000' } })
    // @ts-expect-error motion 只接受布尔，不接受动效参数
    declarePlaceholderStyle('owner', [], 'translucent', { motion: { durationMs: 100, easing: 'linear' } })
    // @ts-expect-error 占位族没有节点变体
    declarePlaceholderStyle('owner', [], 'node')
    // @ts-expect-error 候选族当前只有悬停节点变体
    declareCandidateStyle('owner', [], 'edge')
    // @ts-expect-error 聚焦族不接受 danger
    declareFocusStyle('owner', [], 'label', { danger: true })
    // @ts-expect-error 聚焦族没有定位提示的节点变体
    declareFocusStyle('owner', [], 'node')
}

void unreachableTypeGuards
