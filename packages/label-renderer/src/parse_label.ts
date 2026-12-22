/** 文本段：保留原文。 */
export interface TextSegment {
    kind: 'text'
    text: string
}

/** 公式段：`tex` 为公式源码，`display` 为 true 表示块级公式。 */
export interface MathSegment {
    kind: 'math'
    tex: string
    display: boolean
}

/** 标签解析得到的段，按出现顺序排列。 */
export type LabelSegment = TextSegment | MathSegment

/**
 * 把标签源码拆成文本段与公式段。
 *
 * @remarks
 * 支持 `$...$`、`\(...\)` 行内公式与 `$$...$$`、`\[...\]` 块级公式；`\$` 在文本中转义为字面量 `$`。
 * 行内定界符不跨行，块级定界符可跨行；未闭合的定界符按普通文本保留，后续内容继续解析。
 * `$...$` 要求开 `$` 右侧非空白、闭 `$` 左侧非空白且右侧不紧跟数字，否则不当作公式。
 *
 * @param source - 标签源码
 * @returns 按出现顺序排列的段列表；相邻文本合并为一段，空源码返回空数组
 */
export function parseLabel(source: string): LabelSegment[] {
    const segments: LabelSegment[] = []
    let text = ''
    let index = 0

    while (index < source.length) {
        if (source.startsWith('\\$', index)) {
            text += '$'
            index += 2
            continue
        }

        if (source.startsWith('$$', index)) {
            const closeIndex = findDelimitedClose(source, index + 2, '$$', true)
            if (closeIndex !== -1) {
                appendTextSegment(segments, text)
                text = ''
                segments.push({ kind: 'math', tex: source.slice(index + 2, closeIndex), display: true })
                index = closeIndex + 2
            } else {
                text += '$$'
                index += 2
            }
            continue
        }

        if (source.startsWith('\\[', index)) {
            const closeIndex = findDelimitedClose(source, index + 2, '\\]', true)
            if (closeIndex !== -1) {
                appendTextSegment(segments, text)
                text = ''
                segments.push({ kind: 'math', tex: source.slice(index + 2, closeIndex), display: true })
                index = closeIndex + 2
            } else {
                text += '\\['
                index += 2
            }
            continue
        }

        if (source.startsWith('\\(', index)) {
            const closeIndex = findDelimitedClose(source, index + 2, '\\)', false)
            if (closeIndex !== -1) {
                appendTextSegment(segments, text)
                text = ''
                segments.push({ kind: 'math', tex: source.slice(index + 2, closeIndex), display: false })
                index = closeIndex + 2
            } else {
                text += '\\('
                index += 2
            }
            continue
        }

        if (source[index] === '$') {
            const closeIndex = findInlineDollarClose(source, index)
            if (closeIndex !== -1) {
                appendTextSegment(segments, text)
                text = ''
                segments.push({ kind: 'math', tex: source.slice(index + 1, closeIndex), display: false })
                index = closeIndex + 1
            } else {
                text += '$'
                index += 1
            }
            continue
        }

        text += source[index] ?? ''
        index += 1
    }

    appendTextSegment(segments, text)
    return segments
}

function findDelimitedClose(source: string, start: number, closeDelimiter: string, allowNewline: boolean): number {
    let index = start

    while (index < source.length) {
        const ch = source[index]
        if (ch === undefined) break

        if (!allowNewline && (ch === '\n' || ch === '\r')) {
            return -1
        }
        if (source.startsWith(closeDelimiter, index)) {
            return index
        }
        if (ch === '\\') {
            const next = source[index + 1]
            if (!allowNewline && (next === '\n' || next === '\r')) {
                return -1
            }
            index += 2
            continue
        }

        index += 1
    }

    return -1
}

function findInlineDollarClose(source: string, openIndex: number): number {
    const openNext = source[openIndex + 1]
    if (openNext === undefined || isWhitespace(openNext)) {
        return -1
    }

    let index = openIndex + 1

    while (index < source.length) {
        const ch = source[index]
        if (ch === undefined) break

        if (ch === '\n' || ch === '\r') {
            return -1
        }
        if (ch === '\\') {
            const next = source[index + 1]
            if (next === '\n' || next === '\r') {
                return -1
            }
            index += 2
            continue
        }
        if (ch === '$') {
            const previous = source[index - 1] ?? ''
            const next = source[index + 1]
            if (isWhitespace(previous) || (next !== undefined && isDigit(next))) {
                return -1
            }
            return index
        }

        index += 1
    }

    return -1
}

function appendTextSegment(segments: LabelSegment[], text: string): void {
    if (text !== '') {
        segments.push({ kind: 'text', text })
    }
}

function isWhitespace(ch: string): boolean {
    return /\s/.test(ch)
}

function isDigit(ch: string): boolean {
    return ch >= '0' && ch <= '9'
}
