/**
 * 事件模式的两种判定：运行期匹配与注册期重叠。
 *
 * @remarks
 * 两者只认声明侧，共用同一套维度：设备 / 形态 / 按键必须相同，命中种类与修饰键按“通配放行、否则相等”。
 * 区别只在单边与双边：
 * - `matches` 的模式只有一个，`'*'` 在模式一侧放行真值；
 * - `overlaps` 比较两个模式，每个维度各自独立判通配，不能退化成任一方向的 `matches`
 *   ——“命中具体 + 修饰键通配”与“命中通配 + 修饰键具体”在两侧都不命中，却实际重叠。
 *
 * 移动事件没有命中维度：它不参与命中的比较，也不会仅因命中而与别的模式不相容。
 */

import type { EventPattern, HitKindPattern, KeyEventPattern, PointerKeyEventPattern } from './types'

/**
 * 这次真实输入的声明是否落在该模式里。
 *
 * @param when - 绑定的声明；`hitKind` / `modifiers` 可取 `'*'`
 * @param pattern - 真值侧的声明（具体值；传带通配的声明进来只对通配方向成立）
 * @returns 各维度全部相容时为 true
 */
export function matches(when: EventPattern, pattern: EventPattern): boolean {
    if (when.device !== pattern.device) return false
    if (when.form !== pattern.form) return false
    if (when.modifiers !== '*' && when.modifiers !== pattern.modifiers) return false

    const whenHit = hitKindOf(when)
    const patternHit = hitKindOf(pattern)
    if (whenHit !== undefined && patternHit !== undefined && whenHit !== '*' && whenHit !== patternHit) return false

    if (!isKeyed(when)) return true
    return isKeyed(pattern) && when.key === pattern.key
}

/**
 * 两个声明是否可能命中同一次输入。
 *
 * @remarks
 * 只服务注册期冲突报错，运行期不用。逐维判定：通配与任何值重叠，包括通配自身；
 * 两个具体值则必须相等。命中种类与修饰键各自独立判通配。
 *
 * @returns 存在一种各维取值同时落在两个声明里时为 true
 */
export function overlaps(a: EventPattern, b: EventPattern): boolean {
    if (a.device !== b.device) return false
    if (a.form !== b.form) return false
    if (!wildcardOverlap(a.modifiers, b.modifiers)) return false

    const hitA = hitKindOf(a)
    const hitB = hitKindOf(b)
    if (hitA !== undefined && hitB !== undefined && !wildcardOverlap(hitA, hitB)) return false

    if (!isKeyed(a)) return !isKeyed(b)
    return isKeyed(b) && a.key === b.key
}

function wildcardOverlap(a: string, b: string): boolean {
    return a === '*' || b === '*' || a === b
}

/** 声明参与匹配的命中种类；移动没有这一维，返回 undefined 表示不参与比较。 */
function hitKindOf(pattern: EventPattern): HitKindPattern | undefined {
    return 'hitKind' in pattern ? pattern.hitKind : undefined
}

function isKeyed(pattern: EventPattern): pattern is KeyEventPattern | PointerKeyEventPattern {
    return 'key' in pattern
}
