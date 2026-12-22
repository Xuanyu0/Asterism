> 上级入口：项目根目录的项目级 `AGENTS.md`；本文件只写本目录特有规则

# label-renderer/ — 包级规则

本文件位于包根，同时覆盖 `src/` 与 `tests/`。

## 包纯净边界

- 只做标签字符串的解析与公式 HTML 渲染，运行时依赖仅 `katex`。
- 不访问 DOM / `window`，不依赖浏览器 API 或 Vue；不引入 CSS。
- 不认识 GraphData、Cytoscape、节点、边等应用概念。
- 公开 API 只经 `src/index.ts` 导出；改导出面即改消费者可见 API。

外部目录层 `Cytoscape 渲染与交互层` 的定义见项目级 [AGENTS.md](../../AGENTS.md) §项目架构；下图沿用该层名，展示本包与标签映射、标签浮层的对接与数据流向。

```text
标签渲染包
    ≝ 把标签文本解析为文本段与公式段、并渲染成可直接插入 DOM 的 HTML 字符串的纯函数包
    = packages/label-renderer/src/
        ├── parse_label.ts   ≝ 把标签源码拆成文本段与公式段
        ├── render_label.ts  ≝ 转义文本并按 KaTeX 渲染公式段为 HTML
        └── index.ts         ≝ 包的公开入口
    s.t. ¬依赖 DOM ∧ ¬依赖前端框架 ∧ ¬依赖 GraphData

    §Cytoscape 渲染与交互层: utils/mapper-utils/cy_element_mapper.ts
    ↓ 标签文本
    ↓ `parseLabel`
    LabelSegment[]
    ↓ `renderLabel`
    可插入 DOM 的 HTML 字符串（`data.labelHtml`）
    ↓ `syncFromGraphData`
    §Cytoscape 渲染与交互层: label_overlay.ts
```

## 包形态与前端消费

- `package.json` 的 `main` / `types` 指向 `./src/index.ts`，本包无构建步骤，与 `packages/graph-engine` 一样直接消费源码。
- 前端经 tsconfig paths 与 vite / vitest alias 指向 `packages/label-renderer/src`，`import { renderLabel } from '@my-project/label-renderer'` 直接消费源码。
- KaTeX CSS 由消费方自行引入，本包不携带样式。

## 测试

- 测试位于包根 `tests/`（`src/` 之外），vitest 只收集 `tests/**/*.test.ts`。
- vitest 已全局启用：`.test.ts` 中禁止 `import { ... } from 'vitest'`，使用全局 `test()` / `describe()` / `expect()`，禁止 `it()`。
- 测试跑 Node 环境，以相对路径 `../src/...` import 被测模块。

## 修改后检查

在仓库根目录执行：

```bash
pnpm --filter @my-project/label-renderer test
pnpm --filter @my-project/label-renderer type-check
npx prettier --check "packages/label-renderer/{src,tests}/**/*.ts"
python3 scripts/format_architecture_blocks.py --check --doc packages/label-renderer/AGENTS.md
python3 scripts/check_architecture_paths.py --doc packages/label-renderer/AGENTS.md
```
