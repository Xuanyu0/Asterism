import { renderLabel } from '../src/index'

describe('renderLabel', () => {
    test('renders plain text without formula', () => {
        expect(renderLabel('hello world')).toEqual({
            html: 'hello world',
            hasFormula: false,
            source: 'hello world',
        })
        expect(renderLabel('')).toEqual({ html: '', hasFormula: false, source: '' })
    })

    test('escapes HTML in text and converts newlines to br', () => {
        const source = '<b>Tom & "Jerry"\'s</b>\nnext\r\nline\rend\tagain'
        expect(renderLabel(source)).toEqual({
            html: '&lt;b&gt;Tom &amp; &quot;Jerry&quot;&#39;s&lt;/b&gt;<br>next<br>line<br>end\tagain',
            hasFormula: false,
            source,
        })
    })

    test('renders inline and display formulas through KaTeX', () => {
        const inline = renderLabel('$x^2$')
        expect(inline.hasFormula).toBe(true)
        expect(inline.source).toBe('$x^2$')
        expect(inline.html).toContain('class="katex"')
        expect(inline.html).not.toContain('katex-display')

        const display = renderLabel('$$x^2$$')
        expect(display.hasFormula).toBe(true)
        expect(display.source).toBe('$$x^2$$')
        expect(display.html).toContain('class="katex-display"')

        expect(renderLabel('\\(x\\)').html).toContain('class="katex"')
        expect(renderLabel('\\[x\\]').html).toContain('class="katex-display"')
    })

    test('renders mixed text and formulas with escaped text', () => {
        const source = '面积 $a^2$ 和\n$$b$$ <ok>'
        const result = renderLabel(source)
        expect(result.hasFormula).toBe(true)
        expect(result.source).toBe(source)
        expect(result.html.startsWith('面积 ')).toBe(true)
        expect(result.html).toContain('<br>')
        expect(result.html).toContain('&lt;ok&gt;')
        expect(result.html).toContain('class="katex-display"')
    })

    test('unescapes \\$ in text without marking a formula', () => {
        expect(renderLabel('\\$5 + \\$6')).toEqual({
            html: '$5 + $6',
            hasFormula: false,
            source: '\\$5 + \\$6',
        })
    })

    test('keeps unclosed delimiters as plain text', () => {
        expect(renderLabel('a $x')).toEqual({ html: 'a $x', hasFormula: false, source: 'a $x' })
        expect(renderLabel(String.raw`\[x`)).toEqual({
            html: String.raw`\[x`,
            hasFormula: false,
            source: String.raw`\[x`,
        })
    })

    test('degrades invalid formulas without throwing', () => {
        const source = '$\\frac{$'
        expect(() => renderLabel(source)).not.toThrow()
        const result = renderLabel(source)
        expect(result.hasFormula).toBe(true)
        expect(result.source).toBe(source)
        expect(result.html).toContain('katex-error')
    })

    test('falls back to escaped formula source when KaTeX throws', () => {
        const source = '$\\href{https://example.com/?a=1&b=2}{<x>}$'
        const result = renderLabel(source, {
            trust: () => {
                throw new Error('boom')
            },
        })
        expect(result.hasFormula).toBe(true)
        expect(result.source).toBe(source)
        expect(result.html).toBe(
            '<span class="label-renderer-error">\\href{https://example.com/?a=1&amp;b=2}{&lt;x&gt;}</span>',
        )
        expect(result.html).not.toContain('<x>')
    })

    test('passes macros and trust options to KaTeX', () => {
        const source = '$\\RR$'
        const withMacro = renderLabel(source, { macros: { '\\RR': '\\mathbb{R}' } })
        const withoutMacro = renderLabel(source)
        expect(withMacro.hasFormula).toBe(true)
        expect(withMacro.source).toBe(source)
        expect(withMacro.html).toContain('double-struck')
        expect(withoutMacro.html).not.toContain('double-struck')

        const hrefSource = '$\\href{https://example.com}{x}$'
        expect(renderLabel(hrefSource, { trust: true }).html).toContain('href="https://example.com"')
        expect(renderLabel(hrefSource).html).not.toContain('href="https://example.com"')
    })

    test('preserves original source while rendering escaped content', () => {
        const source = 'a\\$b\n$x$'
        const result = renderLabel(source)
        expect(result.source).toBe(source)
        expect(result.hasFormula).toBe(true)
        expect(result.html.startsWith('a$b<br>')).toBe(true)
    })
})
