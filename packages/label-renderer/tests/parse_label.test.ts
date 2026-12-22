import { parseLabel } from '../src/index'

describe('parseLabel', () => {
    test('keeps plain text as one segment', () => {
        expect(parseLabel('hello world')).toEqual([{ kind: 'text', text: 'hello world' }])
    })

    test('returns no segments for empty source', () => {
        expect(parseLabel('')).toEqual([])
    })

    test('parses all four delimiters', () => {
        expect(parseLabel('$a+b$')).toEqual([{ kind: 'math', tex: 'a+b', display: false }])
        expect(parseLabel('$$a+b$$')).toEqual([{ kind: 'math', tex: 'a+b', display: true }])
        expect(parseLabel('\\(a+b\\)')).toEqual([{ kind: 'math', tex: 'a+b', display: false }])
        expect(parseLabel('\\[a+b\\]')).toEqual([{ kind: 'math', tex: 'a+b', display: true }])
    })

    test('keeps inner whitespace for unambiguous delimiters and block formulas', () => {
        expect(parseLabel('$$ x + y $$')).toEqual([{ kind: 'math', tex: ' x + y ', display: true }])
        expect(parseLabel('\\( x + y \\)')).toEqual([{ kind: 'math', tex: ' x + y ', display: false }])
    })

    test('merges adjacent text and keeps formula order', () => {
        expect(parseLabel('前 $a$ 中 $$b$$ 后')).toEqual([
            { kind: 'text', text: '前 ' },
            { kind: 'math', tex: 'a', display: false },
            { kind: 'text', text: ' 中 ' },
            { kind: 'math', tex: 'b', display: true },
            { kind: 'text', text: ' 后' },
        ])
        expect(parseLabel('$a$$b$')).toEqual([
            { kind: 'math', tex: 'a', display: false },
            { kind: 'math', tex: 'b', display: false },
        ])
        expect(parseLabel('a$b$c\\(d\\)e')).toEqual([
            { kind: 'text', text: 'a' },
            { kind: 'math', tex: 'b', display: false },
            { kind: 'text', text: 'c' },
            { kind: 'math', tex: 'd', display: false },
            { kind: 'text', text: 'e' },
        ])
    })

    test('unescapes \\$ in text', () => {
        expect(parseLabel('price \\$5')).toEqual([{ kind: 'text', text: 'price $5' }])
        expect(parseLabel('\\$x\\$')).toEqual([{ kind: 'text', text: '$x$' }])
        expect(parseLabel('a\\$b\\$c')).toEqual([{ kind: 'text', text: 'a$b$c' }])
        expect(parseLabel('\\$5 and $x$')).toEqual([
            { kind: 'text', text: '$5 and ' },
            { kind: 'math', tex: 'x', display: false },
        ])
    })

    test('rejects currency-like dollar patterns', () => {
        expect(parseLabel('It costs $5 and $10.')).toEqual([{ kind: 'text', text: 'It costs $5 and $10.' }])
        expect(parseLabel('$ x$')).toEqual([{ kind: 'text', text: '$ x$' }])
        expect(parseLabel('$x $')).toEqual([{ kind: 'text', text: '$x $' }])
        expect(parseLabel('$x$5')).toEqual([{ kind: 'text', text: '$x$5' }])
        expect(parseLabel('($x$)')).toEqual([
            { kind: 'text', text: '(' },
            { kind: 'math', tex: 'x', display: false },
            { kind: 'text', text: ')' },
        ])
    })

    test('does not swallow content after an invalid dollar closing', () => {
        expect(parseLabel('$x$5 and $y$')).toEqual([
            { kind: 'text', text: '$x$5 and ' },
            { kind: 'math', tex: 'y', display: false },
        ])
        expect(parseLabel('$a $b$')).toEqual([
            { kind: 'text', text: '$a ' },
            { kind: 'math', tex: 'b', display: false },
        ])
    })

    test('keeps newlines in text and display formulas, but not in inline formulas', () => {
        expect(parseLabel('line1\nline2')).toEqual([{ kind: 'text', text: 'line1\nline2' }])
        expect(parseLabel('$$\na + b\n$$')).toEqual([{ kind: 'math', tex: '\na + b\n', display: true }])
        expect(parseLabel('\\[\na + b\n\\]')).toEqual([{ kind: 'math', tex: '\na + b\n', display: true }])
        expect(parseLabel('$a\nb$')).toEqual([{ kind: 'text', text: '$a\nb$' }])
        expect(parseLabel('$a\n$b$')).toEqual([
            { kind: 'text', text: '$a\n' },
            { kind: 'math', tex: 'b', display: false },
        ])
        expect(parseLabel('\\(a\nb\\)')).toEqual([{ kind: 'text', text: '\\(a\nb\\)' }])
    })

    test('respects backslash escapes inside math', () => {
        expect(parseLabel(String.raw`$a \$ b$`)).toEqual([{ kind: 'math', tex: String.raw`a \$ b`, display: false }])
        expect(parseLabel(String.raw`$a \\$`)).toEqual([{ kind: 'math', tex: String.raw`a \\`, display: false }])
        expect(parseLabel(String.raw`$$a \$ b$$`)).toEqual([{ kind: 'math', tex: String.raw`a \$ b`, display: true }])
        expect(parseLabel(String.raw`\(a\\)b\)`)).toEqual([{ kind: 'math', tex: String.raw`a\\)b`, display: false }])
        expect(parseLabel(String.raw`\[a \\] b\]`)).toEqual([{ kind: 'math', tex: String.raw`a \\] b`, display: true }])
    })

    test('keeps unclosed delimiters as text', () => {
        expect(parseLabel('$')).toEqual([{ kind: 'text', text: '$' }])
        expect(parseLabel('$$')).toEqual([{ kind: 'text', text: '$$' }])
        expect(parseLabel(String.raw`\(`)).toEqual([{ kind: 'text', text: String.raw`\(` }])
        expect(parseLabel(String.raw`\[`)).toEqual([{ kind: 'text', text: String.raw`\[` }])
        expect(parseLabel('a $x')).toEqual([{ kind: 'text', text: 'a $x' }])
        expect(parseLabel('a $$x')).toEqual([{ kind: 'text', text: 'a $$x' }])
        expect(parseLabel('a \\(x')).toEqual([{ kind: 'text', text: 'a \\(x' }])
    })

    test('continues parsing after unclosed delimiters', () => {
        expect(parseLabel('$x \\(y\\)')).toEqual([
            { kind: 'text', text: '$x ' },
            { kind: 'math', tex: 'y', display: false },
        ])
        expect(parseLabel(String.raw`\[x $y$`)).toEqual([
            { kind: 'text', text: String.raw`\[x ` },
            { kind: 'math', tex: 'y', display: false },
        ])
        expect(parseLabel('$$x $y$')).toEqual([
            { kind: 'text', text: '$$x ' },
            { kind: 'math', tex: 'y', display: false },
        ])
    })

    test('accepts empty delimited formulas but not empty dollar inline math', () => {
        expect(parseLabel('$$$$')).toEqual([{ kind: 'math', tex: '', display: true }])
        expect(parseLabel('\\(\\)')).toEqual([{ kind: 'math', tex: '', display: false }])
        expect(parseLabel('\\[\\]')).toEqual([{ kind: 'math', tex: '', display: true }])
        expect(parseLabel('$ $')).toEqual([{ kind: 'text', text: '$ $' }])
    })
})
