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

## 工具激活下为画布元素添加样式的代码开发

工具要在画布上表达「某个视觉状态」（选中、待确认、预览、碰撞等）时，只有一条通道：**元素 class 表**，且只有一个动词：**声明**。

1. **只声明不增量**：`renderer.setOwnerClasses(owner, elementIds, className)` —— 语义是「该 owner 的该类视觉，当前就该是这些元素」。传空数组即卸掉该 owner 的该类。不提供 `addNodeClass` / `removeNodeClass` 之类的增量入口。
   > 理由：元素 class 表在 `syncFromGraphData` 末尾被重放，增量写入的 class 也会连同「本应撤销的旧增量」一起被重放——碰撞红框会永久粘住（已发生过一次的真实回归）。声明式每次给出应然集合，天然不会残留。
2. **每个视觉状态各占一个 (owner, className) 槽位**，每次状态变化都重新声明它的完整集合；无该状态时声明空数组。
3. **owner = 声明者的名字**（工具 id 或明确的职责名）。同一 owner + 同一 className 视为「同一个集合」，重复调用整体替换。
4. **绑定点不在视图**：`.vue` 不出现任何 class 名、不绑定 class；视图只转发语义事件。
5. **class 名定义在本目录 `cy_style.ts`**，工具只声明元素 ID 集合。
6. **同步语义**：整图重建会抹掉元素上的全部 class；渲染层在 `syncFromGraphData` 末尾先修剪元素 class 表再重放，**工具不需要在 sync 后手动补 class**。
7. **不要跨 owner 共用同一个 className**：移除时无法区分归属；同一元素被多个 owner 施加不同 class 是允许的。
8. **未挂载时静默 no-op**：工具可在 `setup` 期安全调用元素 class 表接口。
9. **按 owner 整清**用 `renderer.clearAllPreviews(owner)`（工具 `deactivate` 时调用）。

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
