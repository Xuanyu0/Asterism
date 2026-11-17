/**
 * 输入层的无状态工具。
 *
 * @remarks
 * 只放与状态无关的纯函数；需要读写输入状态的能力留在 `input_state.ts`。
 */

import type { Hit } from './types'

/**
 * 两次命中是否指向同一元素。
 *
 * @remarks
 * 全仓命中相等判定的唯一实现：两个“未识别”视为相同，同种类则比较 id。
 * 命中已从字符串改为对象，引用比较永远为假，故所有等值判断都必须走这里。
 */
export function hitsEqual(a: Hit, b: Hit): boolean {
    if (a.kind === 'unknown' || b.kind === 'unknown') return a.kind === b.kind
    return a.kind === b.kind && a.id === b.id
}
