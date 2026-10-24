> 上级入口：项目根目录的项目级 `AGENTS.md`；本文件只写本目录特有规则

## 三层状态与响应优先级

交互状态分三层，响应**从内到外**：

| 层 | 持有者 | 决定什么 |
| --- | --- | --- |
| 内层 | 工具（本目录） | 本工具的交互语义、调哪个能力 |
| 中层 | `mediator.ts` | 哪个工具处于激活态、工具之间的路由 |
| 外层 | `views/Graph.vue` | 画布级事实规范化、全局兜底 |

输入到达时先问内层；内层没注册/没处理才外传。**外层定义是默认值，内层定义是覆盖**——不要在外层写"某键等于某语义"的工具特有判断。

## 工具 = 上下文闭包

- `activate()` 注册上下文绑定、初始化状态；`deactivate()` 逐个释放绑定、清状态、清视觉。
- 上下文绑定的形状与 `useRenderer().trackCursor()` 一致：**注册返回 disposer**，停用时调用。
- 工具之间的差异只写在闭包里；不要扩散到能力层或装配层。
- 同一能力的**调用方式**（键位、按钮、修饰键）属于闭包；能力实现不属于。

## 能力外借，不在工具内重造

- 平移、框选（含矩形与命中）、元素样式表由渲染层提供；本目录只调用。
- 选中集用 `createSelection()` 工厂，**每个工具一份**，切换工具即隔离。
- 禁止直接操作 `cy`；禁止在工具里出现 class 名（用 `setOwnerClasses` 声明）。
- 需要过程中的实时数据（如框选进度）时，用**注册回调 + disposer** 的形状——与 `useRenderer().trackCursor()` 一致：`activate` 注册、`deactivate` 调用 stop。

## 多选的具体约定

- 合并方式统一为 `altKey ? union（只加不减） : flip（翻转）`，用 `selection.applyBoxByModifiers` 表达。
- `multiSelection.onConfirm` 必须幂等（空选中 / 已拾取 / 提交中都是空操作）。
- `multiSelection.onClear` 只清选中，不退出工具。
- 确认入口只有一条：装配层调 `mediator.onConfirmSelection()`。

## 术语注释

本目录会引入 `binding` / `session` / `capability` / `selection` 等词。它们在**首次出现处**必须有 TSDoc 写明本项目含义（例如"session = 一次手势的生命周期容器，不是登录会话"），不能只写英文名。

> 模型与判据全文见 `docs/开发文档/日常开发文档/参考/工具能力闭包与快捷键设计.md`。
