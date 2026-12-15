/**
 * 五个语义效果族的声明入口。
 *
 * @remarks
 * 入口只把变体翻译成属性值，一次调用交给渲染层的 declareStyles；叠加与退出由渲染层与调用方负责。
 * 动效参数集中在效果定义；options.motion 只控制开关，缺省开启。除聚焦族外，可经 options.danger 叠加该族的危险样式。
 */

import { useRenderer } from '@/cytoscape/useRenderer'

import { VISUAL_EFFECTS } from './effect_definitions'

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
} from './effect_definitions'

/** 占位、候选、已选、拾取四族入口的选项：可覆盖默认动效，可叠加危险修饰。 */
export interface EffectStyleOptions {
    motion?: boolean
    danger?: boolean
}

/** 聚焦族入口的选项：没有危险修饰。 */
export interface FocusStyleOptions {
    motion?: boolean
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
    options?: EffectStyleOptions,
): void {
    const family = VISUAL_EFFECTS.selected
    declareFamilyStyle(owner, elementIds, family.variants[variant], family, options)
}

/** 声明聚焦族的完整样式集合。 */
export function declareFocusStyle(
    owner: string,
    elementIds: readonly string[],
    variant: FocusVariant,
    options?: FocusStyleOptions,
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

function declareFamilyStyle(
    owner: string,
    elementIds: readonly string[],
    variant: EffectVariant,
    family: {
        readonly danger?: EffectDanger
        readonly motion: EffectMotion
    },
    options?: EffectStyleOptions,
): void {
    const styles = resolveStyles(variant, family.danger, options)
    const motion = options?.motion === false ? undefined : family.motion
    useRenderer().declareStyles(owner, buildTargets(elementIds, styles), motion)
}

/** 变体属性值；danger 打开时按变体元素种类叠加该族的危险样式。 */
function resolveStyles(
    variant: EffectVariant,
    danger: EffectDanger | undefined,
    options?: EffectStyleOptions,
): EffectStyles {
    const dangerStyles = options?.danger ? danger?.styles[variant.kind] : undefined
    return dangerStyles ? { ...variant.styles, ...dangerStyles } : variant.styles
}

function buildTargets(elementIds: readonly string[], styles: EffectStyles): ReadonlyMap<string, EffectStyles> {
    return new Map(elementIds.map((id): [string, EffectStyles] => [id, styles]))
}
