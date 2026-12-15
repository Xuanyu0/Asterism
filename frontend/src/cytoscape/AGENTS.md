> 上级入口：项目根目录的项目级 `AGENTS.md`；本文件只写本目录特有规则

## 文件夹特殊规则

- frontend/src/cytoscape 下允许使用 cy 来作为 cytoscape 的简写
- 函数语义明确就拆分，即使只有一处调用方（见下方「对上级规则的覆盖」）
- cytoscape 库的 import 只出现在本目录（渲染运行时、popper、交互中的值/类型 import，含对应测试的类型 import）；其他目录不得直接 `import 'cytoscape'`，外部库隔离边界应保持

## cy 引用边界与能力归属

判断某个模块能不能碰 `cy`、该不该放进本目录，用下面三条，而不是"只有 `useRenderer` 能碰 cy"：

1. **生命周期唯一**：`cy` 的创建与销毁只归 `useRenderer`；其它模块不得 `cytoscape({...})` / `cy.destroy()`。
2. **共享即上收**：被工具层内**多个工具共享**、且需要操作 `cy` 的能力，归本目录，经 `RendererAPI` 暴露。
3. **单一消费者看职责**：只服务一个消费者、且职责属于其它层时，允许独立存在并以参数借用 `cy`——`cy_popper` 服务浮空窗定位，属此列。

配套：任何模块都不得持有**模块级** `cy` 引用（只允许参数传入 + 闭包持有）；`cytoscape` 的 import 仍只出现在本目录。

## 事实与决策的边界

本目录只产出两类东西：**事实**（指针/事件规范化后的描述）与**能力**（平移、框选、样式表）。"这次输入意味着什么、该调用哪个能力"属于工具层（内层优先），本目录不得替工具判断。

- 手势不要按"模式"建模：指针是资源，但**按钮才是通道**，左键与中键可以并存。
- 能力自带子手势的跟踪（如开始平移后自己跟到抬起）；"要不要开始"由调用方决定。
- **和弦按钮不会有第二个 `pointerdown` / `pointerup`**：按钮在位状态必须从 `event.buttons` 位掩码差分得到（`1`=左 `2`=右 `4`=中）。靠 `pointerdown(button=1)` 检测"框选中按中键"永远收不到事件。

> 模型全文与现状差距见 `docs/开发文档/日常开发文档/参考/工具能力闭包与快捷键设计.md`。

## 画布元素样式的代码开发

渲染层有两套样式机制：新的样式声明表（`declareStyles`）与旧的元素 class 表（`setOwnerClasses` / `clearAllPreviews` / `animateElementStyle`）。旧机制只服务尚未迁移的工具，迁移完成后退役；新代码一律走声明表。

### 样式声明表

工具要在画布上表达「某个视觉状态」（选中、待确认、预览、碰撞等）时，只有一个通道与一个动词：**声明**。

1. **只声明不增量**：`renderer.declareStyles(owner, targets, motion?)` —— 一次调用给出该 owner 的完整集合：`targets` 是元素 ID 到样式属性值对象的映射；传空映射即撤销该 owner 的全部声明。不提供增量入口。
   > 理由：声明表在 `syncFromGraphData` 末尾重放，增量写入也会连同「本应撤销的旧增量」一起重放——声明式每次给出应然集合，天然不会残留。
2. **覆盖与回退**：同一元素同一属性由最后声明它的 owner 覆盖；撤销后露出上一个声明，无人覆盖时移除该属性的内联样式。
3. **动效并入声明**：带 `motion` 时从当前渲染值过渡；按 Cytoscape 属性类型分流，仅数值与颜色插值，其余立刻写入；补间结束内联样式保留，终态由声明撑住。
4. **owner = 声明者的标识**（工具 id 或明确的职责名）。
5. **工具不直接调 `declareStyles`**：工具经 `capabilities/visual-effect/` 的 `declare…Style` 入口声明语义效果；样式属性名与值集中在效果定义，不写入 `cy_style.ts`，也不出现在工具代码中。
6. **同步语义**：整图重建会换成新元素，渲染层在 `syncFromGraphData` 末尾修剪失效元素并按声明顺序重放，**工具不需要在 sync 后手动补样式**。
7. **未挂载时静默 no-op**：工具可在 `setup` 期安全调用声明入口。

### 旧的元素 class 表（待退役）

尚未迁移的工具仍使用 `setOwnerClasses` / `clearAllPreviews`，规则保持原样：

- 只声明不增量；每个视觉状态占一个 (owner, className) 槽位。
- 不跨 owner 共用 className。
- 按 owner 整清用 `clearAllPreviews`。
- class 名定义在本目录 `cy_style.ts`。

不要新增基于 class 表的工具样式；新增视觉状态应登记到 `capabilities/visual-effect/`。

## 领域名词必须就地解释

本目录引入的领域名词（`fact` / `channel` / `stage` / `hit` / `modifiers` / `session` / `capability` / `binding`）在**首次出现处**必须有 TSDoc 写明它在本项目的**特定含义**，不能只写英文名。

理由：这些词在日常英语里有泛义，且容易与既有概念撞车——`phase` 会与 DOM 的 `eventPhase`（捕获/冒泡）混淆，`session` 会与登录会话混淆。不解释，读者只能按字面猜，猜错一次就会写错一层。

## 锚定句柄契约

`cy_popper` 的 `attachElementPopper` 是实现处，`RendererAPI.attachPopper` 是它对工具层的包装，两者共用：

- `update` 重算锚定位置；`destroy` 解绑 `position` / `pan` / `zoom` / `resize` 监听并清理 popper。
- 未挂载或目标元素不存在时返回 no-op 句柄（`update` / `destroy` 空实现），不抛错。
- 调用方必须持有句柄，在关闭 / 切换目标 / 卸载时调 `destroy`，否则监听泄漏。
- 锚定几何：节点取包围盒中心，边取中点（即包围盒中心）。

## 对上级规则的覆盖

「函数语义明确就拆分」显式覆盖 项目级 `AGENTS.md`「单次调用函数是否内联」的默认规则：本目录以职责清晰优先，即使多参单次调用，只要语义明确同样拆分，不因参数多而内联。
