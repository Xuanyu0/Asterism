/**
 * 语义效果族的纯数据登记：变体属性值、危险通道、默认动效与效果层常量。
 *
 * @remarks
 * 属性值照抄迁移前的样式表工具规则与各工具内的样式常量；颜色与数值集中为这里导出的常量。
 * 危险修饰按元素种类给出替换样式，只有已选族保留。
 */

import { CANVAS_EDGE_BASE_COLOR, CANVAS_NODE_TEXT_OPACITY } from '@/cytoscape/cy_style'

/** 画布警示色：碰撞与删除目标共用。 */
export const CANVAS_WARNING_COLOR = '#f87171'

/** 删除目标的节点描边宽度。 */
export const CANVAS_DELETE_OUTLINE_WIDTH = 4

/** 节点描边的默认间隙。 */
export const CANVAS_NODE_OUTLINE_OFFSET = 4

/** 起点候选描边的间隙。 */
export const CANVAS_SOURCE_HOVER_OUTLINE_OFFSET = 16

/** 节点标签的聚焦不透明度。 */
export const CANVAS_NODE_FOCUS_TEXT_OPACITY = 1

/** 候选节点描边的不透明度：候选态与清除态共用。 */
export const CANVAS_CANDIDATE_OUTLINE_OPACITY = 0.7

/** 已选节点描边的不透明度。 */
export const CANVAS_SELECTED_OUTLINE_OPACITY = 1

/** 效果属性值：属性名到数值或字符串的只读映射。 */
export type EffectStyles = Readonly<Record<string, number | string>>

/** 元素种类。 */
type ElementKind = 'node' | 'edge'

/** 占位族变体：半透明与隐形。 */
type PlaceholderKind = 'translucent' | 'invisible'

/** 候选族变体：悬停候选与移出后的清除态。 */
type CandidateKind = 'node' | 'node-clear'

/** 已选族变体：普通节点、普通边、已选起点与各自的清除态。 */
type SelectedKind = ElementKind | 'source' | 'node-clear' | 'edge-clear'

/** 聚焦族变体：标签聚焦、标签清除态与定位提示（节点 / 边）。 */
type FocusKind = 'label' | 'label-clear' | 'locate-node' | 'locate-edge'

/** 拾取族变体：拾取中与清除态。 */
type PickedKind = 'node' | 'node-clear'

/** 动效参数：时长与缓动。 */
export interface EffectMotion {
    readonly durationMs: number
    readonly easing: 'linear' | 'ease-out'
}

/** 危险修饰：删除用描边；按元素种类给出替换变体的完整样式。 */
export interface EffectDanger {
    readonly kind: 'deletion'
    readonly channel: 'outline'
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

/** 图数据尺寸过渡的动效。 */
export const GRAPH_SIZE_TRANSITION_MOTION = { durationMs: 160, easing: 'ease-out' } as const satisfies EffectMotion

/** 各效果族的值表：变体只能是这里登记的字面量，调用方不传属性值。 */
export const VISUAL_EFFECTS = {
    // 预览节点与生长端点；opacity 过渡照抄迁移前的 90ms 与默认 linear
    placeholder: {
        variants: {
            translucent: { kind: 'node', styles: { opacity: 0.5, events: 'no' } },
            invisible: { kind: 'node', styles: { opacity: 0, events: 'no' } },
        },
        motion: { durationMs: 90, easing: 'linear' },
    },
    // 加边悬停候选起点；清除态取 add_edge 的 NODE_BASE_OUTLINE
    candidate: {
        variants: {
            node: {
                kind: 'node',
                styles: {
                    'outline-color': '#3b82f6',
                    'outline-width': 4,
                    'outline-opacity': CANVAS_CANDIDATE_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': CANVAS_SOURCE_HOVER_OUTLINE_OFFSET,
                },
            },
            'node-clear': {
                kind: 'node',
                styles: {
                    'outline-color': '#3b82f6',
                    'outline-width': 0,
                    'outline-opacity': CANVAS_CANDIDATE_OUTLINE_OPACITY,
                    'outline-offset': CANVAS_SOURCE_HOVER_OUTLINE_OFFSET,
                },
            },
        },
        motion: { durationMs: 90, easing: 'ease-out' },
    },
    // 多选节点与边、已选起点；清除态取删除工具的退出常量，默认动效取自迁移前的高亮常量
    selected: {
        variants: {
            node: {
                kind: 'node',
                styles: {
                    'outline-color': '#10b981',
                    'outline-width': 3,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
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
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-style': 'solid',
                    'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                },
            },
            'node-clear': {
                kind: 'node',
                styles: {
                    'outline-color': CANVAS_WARNING_COLOR,
                    'outline-width': 0,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
                    'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
                },
            },
            'edge-clear': {
                kind: 'edge',
                styles: { 'line-color': CANVAS_EDGE_BASE_COLOR, 'target-arrow-color': CANVAS_EDGE_BASE_COLOR },
            },
        },
        danger: {
            kind: 'deletion',
            channel: 'outline',
            styles: {
                node: {
                    'outline-color': CANVAS_WARNING_COLOR,
                    'outline-width': CANVAS_DELETE_OUTLINE_WIDTH,
                    'outline-opacity': CANVAS_SELECTED_OUTLINE_OPACITY,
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
    // 标签聚焦与定位提示；标签清除态回到基础标签透明度，定位提示由调用方定时撤销
    focus: {
        variants: {
            label: { kind: 'node', styles: { 'text-opacity': CANVAS_NODE_FOCUS_TEXT_OPACITY } },
            'label-clear': { kind: 'node', styles: { 'text-opacity': CANVAS_NODE_TEXT_OPACITY } },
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
        motion: { durationMs: 160, easing: 'ease-out' },
    },
    // 拖拽中的节点；清除态回到不透明，动效照抄迁移前的 90ms 与默认 linear
    picked: {
        variants: {
            node: { kind: 'node', styles: { opacity: 0.6 } },
            'node-clear': { kind: 'node', styles: { opacity: 1 } },
        },
        motion: { durationMs: 90, easing: 'linear' },
    },
    // 碰撞警示：只改边框色，由调用方以 motion: false 保持瞬时
    warning: {
        variants: {
            node: { kind: 'node', styles: { 'border-color': CANVAS_WARNING_COLOR } },
        },
        motion: { durationMs: 90, easing: 'linear' },
    },
} as const satisfies {
    placeholder: EffectFamily<PlaceholderKind>
    candidate: EffectFamily<CandidateKind>
    selected: EffectFamily<SelectedKind>
    focus: EffectFamily<FocusKind>
    picked: EffectFamily<PickedKind>
    warning: EffectFamily<'node'>
}

export type PlaceholderVariant = keyof typeof VISUAL_EFFECTS.placeholder.variants
export type CandidateVariant = keyof typeof VISUAL_EFFECTS.candidate.variants
export type SelectedVariant = keyof typeof VISUAL_EFFECTS.selected.variants
export type FocusVariant = keyof typeof VISUAL_EFFECTS.focus.variants
export type PickedVariant = keyof typeof VISUAL_EFFECTS.picked.variants
export type WarningVariant = keyof typeof VISUAL_EFFECTS.warning.variants
