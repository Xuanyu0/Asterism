/**
 * 输入层的无状态工具。
 *
 * @remarks
 * 需要读写输入状态的能力留在 `input_state.ts`。
 */

import type { Hit } from './types'

/** 模态对话框根与遮罩的识别选择器。 */
export const MODAL_DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"], .import-dialog-overlay, .export-dialog-overlay'

/**
 * 事件是否处于模态对话框上下文。
 *
 * @remarks
 * 事件目标位于对话框内，或文档中仍存在打开的对话框，都视为模态上下文；
 * 命中时画布、导航与浮空窗的全局监听都应让位给对话框自身处理。
 *
 * @param event - 任意 DOM 事件
 * @returns 属于模态对话框上下文时为 true
 */
export function isEventInModal(event: Event): boolean {
    const target = event.target
    if (target instanceof Element && target.closest(MODAL_DIALOG_SELECTOR) !== null) return true
    return document.querySelector(MODAL_DIALOG_SELECTOR) !== null
}

/**
 * 两次命中是否指向同一元素。
 *
 * @remarks
 * 全仓命中相等判定的唯一实现：两个“未识别”视为相同，同种类则比较 id。
 * 命中是对象，引用比较永远为假，所有等值判断都必须走这里。
 */
export function hitsEqual(a: Hit, b: Hit): boolean {
    if (a.kind === 'unknown' || b.kind === 'unknown') return a.kind === b.kind
    return a.kind === b.kind && a.id === b.id
}
