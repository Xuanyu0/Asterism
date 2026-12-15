/**
 * 五个语义效果族的纯数据登记：变体属性值、危险通道与默认动效。
 *
 * @remarks
 * 属性值照抄渲染层样式表的工具规则与各工具内的样式常量；与 CANVAS_* 同源的值直接引用常量。
 * 危险修饰按元素种类给出叠加样式，聚焦族没有危险修饰。
 */

import {
    CANVAS_DELETE_OUTLINE_WIDTH,
    CANVAS_NODE_FOCUS_TEXT_OPACITY,
    CANVAS_NODE_OUTLINE_OFFSET,
    CANVAS_SOURCE_HOVER_OUTLINE_OFFSET,
    CANVAS_WARNING_COLOR,
} from '@/cytoscape/cy_style'

/** 效果属性值：属性名到数值或字符串的只读映射。 */
export type EffectStyles = Readonly<Record<string, number | string>>

/** 元素种类。 */
type ElementKind = 'node' | 'edge'

/** 占位族变体：半透明与隐形。 */
type PlaceholderKind = 'translucent' | 'invisible'

/** 已选族变体：普通节点、普通边与已选起点。 */
type SelectedKind = ElementKind | 'source'

/** 聚焦族变体：标签聚焦（节点）与定位提示（节点 / 边）。 */
type FocusKind = 'label' | 'locate-node' | 'locate-edge'

/** 动效参数：时长与缓动。 */
export interface EffectMotion {
    readonly durationMs: number
    readonly easing: 'linear' | 'ease-out'
}

/** 危险修饰：碰撞用边框色，删除用描边；按元素种类给出叠加样式。 */
export interface EffectDanger {
    readonly kind: 'collision' | 'deletion'
    readonly channel: 'border-color' | 'outline'
    readonly styles: Readonly<Partial<Record<ElementKind, EffectStyles>>>
}

/** 一个变体：所属元素种类与属性值。 */
export interface EffectVariant {
    readonly kind: ElementKind
    readonly styles: EffectStyles
}

/** 一族效果：各变体的属性值、危险修饰与默认动效。 */
interface EffectFamily<Variant extends string> {
    readonly variants: Readonly<Partial<Record<Variant, EffectVariant>>>
    readonly danger?: EffectDanger
    readonly motion: EffectMotion
}

/** 五族值表：变体只能是这里登记的字面量，调用方不传属性值。 */
export const VISUAL_EFFECTS = {
    // 预览节点与生长端点；opacity 过渡照抄样式表的 90ms 与默认 linear
    placeholder: {
        variants: {
            translucent: { kind: 'node', styles: { opacity: 0.5, events: 'no' } },
            invisible: { kind: 'node', styles: { opacity: 0, events: 'no' } },
        },
        danger: {
            kind: 'collision',
            channel: 'border-color',
            styles: { node: { 'border-color': CANVAS_WARNING_COLOR } },
        },
        motion: { durationMs: 90, easing: 'linear' },
    },
    // 加边悬停候选起点；默认动效取自 SOURCE_HOVER_ANIMATION
    candidate: {
        variants: {
            node: {
                kind: 'node',
                styles: {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': CANVAS_SOURCE_HOVER_OUTLINE_OFFSET,
                },
            },
        },
        danger: {
            kind: 'collision',
            channel: 'border-color',
            styles: { node: { 'border-color': CANVAS_WARNING_COLOR } },
        },
        motion: { durationMs: 90, easing: 'ease-out' },
    },
    // 多选节点与边、已选起点；删除目标走描边通道，默认动效取自 NODE_HIGHLIGHT_ANIMATION
    selected: {
        variants: {
            node: {
                kind: 'node',
                styles: {
                    'outline-color': '#10b981',
                    'outline-width': 3,
                    'outline-style': 'solid',
                    'outline-offset': 0,
                },
            },
            edge: {
                kind: 'edge',
                styles: { 'line-color': '#10b981', width: 4, 'target-arrow-color': '#10b981' },
            },
            source: {
                kind: 'node',
                styles: {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-style': 'solid',
                    'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                },
            },
        },
        danger: {
            kind: 'deletion',
            channel: 'outline',
            styles: {
                node: {
                    'outline-color': CANVAS_WARNING_COLOR,
                    'outline-width': CANVAS_DELETE_OUTLINE_WIDTH,
                    'outline-style': 'solid',
                    'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                },
                edge: {
                    'line-color': CANVAS_WARNING_COLOR,
                    'target-arrow-color': CANVAS_WARNING_COLOR,
                },
            },
        },
        motion: { durationMs: 90, easing: 'ease-out' },
    },
    // 标签聚焦与定位提示；默认动效取自 LABEL_FOCUS_ANIMATION
    focus: {
        variants: {
            label: { kind: 'node', styles: { 'text-opacity': CANVAS_NODE_FOCUS_TEXT_OPACITY } },
            'locate-node': {
                kind: 'node',
                styles: {
                    'overlay-color': '#3b82f6',
                    'overlay-opacity': 0.25,
                    'overlay-padding': 10,
                },
            },
            'locate-edge': {
                kind: 'edge',
                styles: { 'line-color': '#3b82f6', width: 4, 'target-arrow-color': '#3b82f6' },
            },
        },
        motion: { durationMs: 150, easing: 'ease-out' },
    },
    // 拖拽中的节点；opacity 过渡照抄样式表的 90ms 与默认 linear
    picked: {
        variants: {
            node: { kind: 'node', styles: { opacity: 0.6 } },
        },
        danger: {
            kind: 'collision',
            channel: 'border-color',
            styles: { node: { 'border-color': CANVAS_WARNING_COLOR } },
        },
        motion: { durationMs: 90, easing: 'linear' },
    },
} as const satisfies {
    placeholder: EffectFamily<PlaceholderKind>
    candidate: EffectFamily<ElementKind>
    selected: EffectFamily<SelectedKind>
    focus: EffectFamily<FocusKind>
    picked: EffectFamily<ElementKind>
}

export type PlaceholderVariant = keyof typeof VISUAL_EFFECTS.placeholder.variants
export type CandidateVariant = keyof typeof VISUAL_EFFECTS.candidate.variants
export type SelectedVariant = keyof typeof VISUAL_EFFECTS.selected.variants
export type FocusVariant = keyof typeof VISUAL_EFFECTS.focus.variants
export type PickedVariant = keyof typeof VISUAL_EFFECTS.picked.variants
