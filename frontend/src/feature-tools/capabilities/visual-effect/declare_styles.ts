/**
 * 语义效果族的声明入口：工具只描述语义，属性值由效果定义决定。
 *
 * @remarks
 * 入口把变体翻译成属性值，一次调用交给渲染层的 declareStyles；叠加与退出由渲染层与调用方负责。
 * 动效参数集中在效果定义，options.motion 只控制开关，缺省开启。
 */

import { useRenderer } from '@/cytoscape/useRenderer'
import { buildGraphDataSizeStyles } from '@/cytoscape/utils/mapper-utils/size_styles'

import { GRAPH_SIZE_TRANSITION_MOTION, VISUAL_EFFECTS } from './effect_definitions'

import type { GraphData } from '@my-project/graph-engine'
import type {
    EffectDanger,
    EffectMotion,
    EffectStyles,
    EffectVariant,
    PlaceholderVariant,
    CandidateVariant,
    SelectedVariant,
    FocusVariant,
    PickedVariant,
    WarningVariant,
} from './effect_definitions'

/** 不带危险修饰的族入口的选项。 */
export interface EffectStyleOptions {
    motion?: boolean
}

/** 已选族入口的选项：可叠加删除危险样式。 */
export interface SelectedStyleOptions extends EffectStyleOptions {
    danger?: boolean
}

/** 声明占位族的完整样式集合。 */
export function declarePlaceholderStyle(
    owner: string,
    elementIds: readonly string[],
    variant: PlaceholderVariant,
    options?: EffectStyleOptions,
): void {
    const family = VISUAL_EFFECTS.placeholder
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/** 声明候选族的完整样式集合。 */
export function declareCandidateStyle(
    owner: string,
    elementIds: readonly string[],
    variant: CandidateVariant,
    options?: EffectStyleOptions,
): void {
    const family = VISUAL_EFFECTS.candidate
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/** 声明已选族的完整样式集合。 */
export function declareSelectedStyle(
    owner: string,
    elementIds: readonly string[],
    variant: SelectedVariant,
    options?: SelectedStyleOptions,
): void {
    const family = VISUAL_EFFECTS.selected
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/** 声明聚焦族的完整样式集合。 */
export function declareFocusStyle(
    owner: string,
    elementIds: readonly string[],
    variant: FocusVariant,
    options?: EffectStyleOptions,
): void {
    const family = VISUAL_EFFECTS.focus
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/** 声明拾取族的完整样式集合。 */
export function declarePickedStyle(
    owner: string,
    elementIds: readonly string[],
    variant: PickedVariant,
    options?: EffectStyleOptions,
): void {
    const family = VISUAL_EFFECTS.picked
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/** 声明碰撞警示的完整样式集合。 */
export function declareWarningStyle(
    owner: string,
    elementIds: readonly string[],
    variant: WarningVariant,
    options?: EffectStyleOptions,
): void {
    const family = VISUAL_EFFECTS.warning
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/**
 * 声明图数据尺寸过渡：按目标图求出每元素尺寸，默认带过渡动效。
 *
 * @remarks
 * 调用方在 `syncFromGraphData` 前声明；同一 owner 再次声明即整体替换目标。
 *
 * @param owner - 声明者标识
 * @param graphData - 目标图数据
 * @param options - `motion: false` 时立刻写入尺寸
 */
export function declareGraphSizeTransition(owner: string, graphData: GraphData, options?: EffectStyleOptions): void {
    const motion = options?.motion === false ? undefined : GRAPH_SIZE_TRANSITION_MOTION
    useRenderer().declareStyles(owner, buildGraphDataSizeStyles(graphData), motion)
}

/**
 * 撤销某 owner 的尺寸声明，露出仍在生效的其他尺寸声明。
 *
 * @param owner - 声明者标识
 */
export function clearGraphSizeTransition(owner: string): void {
    useRenderer().declareStyles(owner, new Map<string, Readonly<Record<string, number | string>>>())
}

function declareFamilyStyle(
    owner: string,
    elementIds: readonly string[],
    variant: EffectVariant,
    family: {
        readonly danger?: EffectDanger
        readonly motion: EffectMotion
    },
    options?: SelectedStyleOptions,
): void {
    const styles = resolveStyles(variant, family.danger, options)
    const motion = options?.motion === false ? undefined : family.motion
    useRenderer().declareStyles(owner, buildTargets(elementIds, styles), motion)
}

/** 变体属性值；danger 打开时用该元素种类的危险样式整体替换变体样式。 */
function resolveStyles(
    variant: EffectVariant,
    danger: EffectDanger | undefined,
    options?: SelectedStyleOptions,
): EffectStyles {
    if (!options?.danger || !danger) return variant.styles
    return danger.styles[variant.kind] ?? variant.styles
}

function buildTargets(elementIds: readonly string[], styles: EffectStyles): ReadonlyMap<string, EffectStyles> {
    return new Map(elementIds.map((id): [string, EffectStyles] => [id, styles]))
}
