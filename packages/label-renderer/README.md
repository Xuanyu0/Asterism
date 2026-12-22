# @my-project/label-renderer

把标签文本中的公式渲染为可插入 DOM 的 HTML 字符串。纯字符串处理，不操作 DOM，不依赖框架。默认不信任 KaTeX 的 `\href` 等外部命令。

## 使用

```ts
import { parseLabel, renderLabel } from '@my-project/label-renderer'

parseLabel('质能方程 $E=mc^2$')
// [
//   { kind: 'text', text: '质能方程 ' },
//   { kind: 'math', tex: 'E=mc^2', display: false },
// ]

renderLabel('质能方程 $E=mc^2$')
// { html: '质能方程 <span class="katex">...</span>', hasFormula: true, source: '质能方程 $E=mc^2$' }
```

## 公开 API

- `parseLabel(source: string): LabelSegment[]`
  - 文本段：`{ kind: 'text'; text: string }`
  - 公式段：`{ kind: 'math'; tex: string; display: boolean }`
- `renderLabel(source: string, options?: RenderLabelOptions): RenderedLabel`
  - 返回 `{ html: string; hasFormula: boolean; source: string }`
  - `RenderLabelOptions` 可向 KaTeX 透传 `macros`、`strict`、`trust`
  - `trust` 默认 `false`，仅对可信输入开启；开启后会放行 `\href` 等命令，存在注入不安全链接的风险

## 支持的语法

- `$...$`：行内公式
- `$$...$$`：块级公式
- `\(...\)`：行内公式
- `\[...\]`：块级公式
- `\$`：文本中的字面量 `$`

- 行内公式不跨行，块级公式可跨行。
- `$...$` 避免货币误判：开 `$` 右侧须非空白，闭 `$` 左侧须非空白且右侧不能紧跟数字。
- 公式内部支持反斜杠转义，`\$` 不会提前结束公式。
- 未闭合的定界符按普通文本保留，后续内容继续解析。

## 边界

- 不渲染 Markdown，只处理上述公式定界符与纯文本。
- 不自带 CSS。前端需自行引入 KaTeX 样式（如 `katex/dist/katex.min.css`）才能正确显示公式。
- 文本会做 HTML 转义（`& < > " '`），换行（`\n`、`\r\n`、`\r`）转为 `<br>`，其余空白原样保留。
- 公式渲染失败不抛异常：无效公式由 KaTeX 降级显示；KaTeX 抛异常时降级为转义后的公式源码，包在 `<span class="label-renderer-error">` 中。
- `hasFormula` 表示源码中存在公式段（即使该公式渲染降级）。
