import type { KatexOptions } from 'katex'

import katex from 'katex'

import { parseLabel } from './parse_label'

/** 透传给 KaTeX 的渲染选项；`trust` 默认关闭，仅对可信输入开启，避免 `\href` 等命令注入不安全链接 */
export type RenderLabelOptions = Pick<KatexOptions, 'macros' | 'strict' | 'trust'>

/** 标签渲染结果 */
export interface RenderedLabel {
    html: string
    hasFormula: boolean
    source: string
}

/**
 * 把标签源码渲染为可直接插入 DOM 的 HTML 字符串。
 *
 * @remarks
 * 文本段做 HTML 转义并把换行（`\n`、`\r\n`、`\r`）转为 `<br>`；公式段经 KaTeX 渲染。
 * KaTeX 抛异常时降级为转义后的公式源码，包在 `span.label-renderer-error` 内，异常不会向外抛出。
 *
 * @param source - 标签源码
 * @param options - 透传给 KaTeX 的选项，仅取 `macros`、`strict`、`trust`（`trust` 默认关闭）
 * @returns 渲染结果，含 HTML、是否包含公式以及原始源码
 */
export function renderLabel(source: string, options?: RenderLabelOptions): RenderedLabel {
    const segments = parseLabel(source)
    let html = ''
    let hasFormula = false

    for (const segment of segments) {
        if (segment.kind === 'text') {
            html += renderText(segment.text)
            continue
        }

        hasFormula = true
        html += renderMath(segment.tex, segment.display, options)
    }

    return { html, hasFormula, source }
}

function renderText(text: string): string {
    return escapeHtml(text).replace(/\r\n?|\n/g, '<br>')
}

function renderMath(tex: string, display: boolean, options?: RenderLabelOptions): string {
    try {
        return katex.renderToString(tex, {
            displayMode: display,
            output: 'html',
            throwOnError: false,
            ...options,
        })
    } catch {
        return renderMathError(tex)
    }
}

function renderMathError(tex: string): string {
    return `<span class="label-renderer-error">${escapeHtml(tex)}</span>`
}

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch)
}

const HTML_ESCAPES: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
}
