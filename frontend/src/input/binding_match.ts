/**
 * 事件模式的两种判定：运行期匹配与注册期重叠。
 *
 * @remarks
 * 两者共用同一套维度：设备 / 形态 / 按键必须相同，命中与修饰键按「通配放行、否则相等」。
 * 区别只在单边与双边：
 * - `matches` 的模式只有一个，`'*'` 在模式一侧放行真实值；
 * - `overlaps` 比较两个模式，每个维度各自独立判通配，不能退化成任一方向的 `matches`
 *   ——「命中具体 + 修饰键通配」与「命中通配 + 修饰键具体」在两侧都不命中，却实际重叠。
 */

import type { InputEvent, KeyInputEvent, PointerButtonInputEvent } from './types'

/**
 * 这次真实输入是否落在该模式里。
 *
 * @param when - 事件模式；`hit` / `modifiers` 可取 `'*'`
 * @param event - 真实事件（具体值；传模式进来只对通配方向成立）
 * @returns 五个维度全部相容时为 true
 */
export function matches(when: InputEvent, event: InputEvent): boolean {
    if (when.device !== event.device) return false
    if (when.form !== event.form) return false
    if (when.modifiers !== '*' && when.modifiers !== event.modifiers) return false
    if (when.hit !== '*' && when.hit !== event.hit) return false

    if (!isKeyed(when)) return true
    return isKeyed(event) && when.key === event.key
}

/**
 * 两个模式是否可能命中同一次输入。
 *
 * @remarks
 * 只服务注册期冲突报错，运行期不用。逐维判定：通配与任何值重叠，包括通配自身；
 * 两个具体值则必须相等。命中与修饰键各自独立判通配。
 *
 * @returns 存在一种五维取值同时落在两个模式里时为 true
 */
export function overlaps(a: InputEvent, b: InputEvent): boolean {
    if (a.device !== b.device) return false
    if (a.form !== b.form) return false
    if (!wildcardOverlap(a.modifiers, b.modifiers)) return false
    if (!wildcardOverlap(a.hit, b.hit)) return false

    if (!isKeyed(a)) return !isKeyed(b)
    return isKeyed(b) && a.key === b.key
}

function wildcardOverlap(a: string, b: string): boolean {
    return a === '*' || b === '*' || a === b
}

function isKeyed(event: InputEvent): event is KeyInputEvent | PointerButtonInputEvent {
    return 'key' in event
}
