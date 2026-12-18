# Asterism 双模型联合深度评审与终极修复指南

> **评审对象**：`Xuanyu0/Asterism` · 锁定提交 `53aa2d2`（`2026-12-18`，Step 22 反馈双模型拆分交付后）  
> **联合审计方式**：  
> - **视角一（全维度架构、细节匠心、体验美学与静态深审）**：基于 40,418 行全量源码、生产构建产物与治理脚本实测（跳过过时文档）。  
> - **视角二（多引擎实证压测与 841 对操作矩阵审计，GPT-6.3 Astra）**：在隔离沙盒内通过 Chrome 158 / Firefox 162 / WebKit 27.2、Windows PowerShell + Ubuntu WSL2、Node 20.19 / 24.16 与真实 Cytoscape/IndexedDB 完成实测复现，详单可溯源至 [Asterism-audit.md](file:///C:/Users/az147/Documents/Codex/2026-12-18/new-chat/outputs/Asterism-audit.md) / [Asterism-audit.html](file:///C:/Users/az147/Documents/Codex/2026-12-18/new-chat/outputs/Asterism-audit.html)。  
>
> **来源徽标说明**：`🤝 双模型共识实锤` · `🧪 6.3 Astra 实测独获` · `📐 静态/数学/体验深审独获`

---

## 一、总评与联合体检仪表盘

### 1.1 一句话定性

**Asterism 是一座用“准形式化、工业级工程底座”浇筑起来的“认知图谱发动机”，目前却还只装了一副极早期的手推车外壳。**

这不是一个常见的“糊出来能跑就行”的个人玩具项目——作者在**单向数据流边界、纯函数图引擎事务性、五维声明式输入、动效/反馈分层与 AI 协作工程治理**上展现出的清醒与克制，已经超过绝大多数中小前端团队的生产代码。但与此同时，工程重心长期偏向底层基建，导致两类反差并存：
1. **产品灵魂离线**：最核心的认知演化能力（`deconstruct` / `induce` / `internalize` / `diverge`）与多选/框选能力至今在真实界面上不可达。
2. **底盘接缝藏着高危实锤 Bug**：两轮独立审计合共捕获 **115+ 处实锤缺陷现象**（其中 Astra 实测确认 107 条，静态/数学/体验深审补全 10 余项独立漏点）。**但不要被总数吓到——它们高度收敛于 32 个核心根因簇**，修掉前 10–15 个关键根因，就能一次性消灭 80% 以上的高危问题。

### 1.2 双系统 / 三浏览器 / 静态实测全景

| 检查项 | Windows (Node 24.16) | Ubuntu WSL2 (Node 24.16) | 诊断要点 |
| :--- | :--- | :--- | :--- |
| **代码体量** | 40,418 行（引擎 7.0k + 引擎测试 6.5k + 前端 26.9k） | 同左 | 引擎测码比近 1:1，工程严肃度极高 |
| **类型检查** | GE `tsc` ✅ · 前端 `vue-tsc` ✅ | GE ✅ · 前端 ✅ | ⚠️ 双端 `noUncheckedIndexedAccess` 开关不对称 |
| **引擎测试** | 251/251 ✅（26 文件） | 251/251 ✅ | ⚠️ `29×29=841` 对实测矩阵仍暴露 243 次抛错与 32 组不可撤销批 |
| **前端测试** | **575/577 ❌**（2 项 Windows 路径分隔符失败） | **577/577 ✅** | ⚠️ AST 扫描证实 **83 个测试文件零挂载 Vue SFC** |
| **只读 Lint** | `oxlint` 3 error · `eslint` 4 error | 同左 | ⚠️ 引擎用同套规则另扫出 9 oxlint + 3 eslint error；无 CI 门禁 |
| **生产构建** | `index.js` 689.9 kB（gzip 224.2 kB） | 字节级 SHA-256 一致 ✅ | 🔴 泄漏两份 dev 工具；首屏空白画布即拉取 **14.1 MB** 未子集化字体 |
| **Node 20.19 兼容** | `pnpm@11.4.0` 启动即报 `node:sqlite` 缺失 ❌ | — | 与 `frontend/package.json` 宣称的 `^20.19.0` 矛盾 |
| **治理脚本** | 术语 227/227 ✅ · 路径 **37/59 ❌** · 对齐 **4 行 ❌** | 路径 0 失败 ✅ · 对齐 **4 行 ❌** | 路径校验为纯 Windows 缺陷；`AGENTS.md` 自身 L321–325 未过对齐检查 |
| **三浏览器实测** | Chrome 158 / Firefox 162 / WebKit 27.2 | — | 复现导入后撤销覆写、跨图误删子树、双标签覆盖、重挂载白屏等核心 P0 |

---

## 二、最值得肯定与保留的项目资产（宏观 × 工程 × 微雕细节）

在谈问题之前，必须如实肯定 Asterism 最稀缺、最值钱的三层积累：

### 2.1 稀缺且清醒的产品哲学
- **管理“学习状态”而非堆砌笔记文本**：通过 `real / virtual`（已知/未知边界）× `directed / undirected` 2×2 矩阵，把“知道自己不知道”形式化为一等图论实体；通过节点半径 $r = u\sqrt{1+d}$、质量 $m = 1+d$、边宽 $\propto \frac{4u\cdot m_1 m_2}{\text{dist}}$ 赋予星图物理引力直觉；用多根森林 + `communication` / `heuristic` 引用节点支撑层级抽象且保持每棵根树封闭可迁移。

### 2.2 五大高水准架构设计
1. **三层规则分层**：硬性结构不变量（常开不可配） / 可选语义规则（按写路径显式门禁） / 偏好开关表（按需启用）职责清晰。
2. **路径压缩 $O(G)$ 森林索引**：`registry_tree_index.ts` 单遍压平父链，且端点不可解时森林规则主动克制不报级联噪音。
3. **铁律级 Cytoscape 边界隔离**：禁用全部原生交互、全仓零 `watch(deep: true)`、映射层浅拷贝 `position` 防 Proxy 写穿、`shallowReactive` + 原始 `Map`/`operationLog` 规避 `structuredClone` 的 `DataCloneError`。
4. **先持久化后翻内存 + 同步 IDB 入队**：`graph_store` 坚持写盘成功再切引用；`indexed_db.ts` 同步入队防事务自动提交、静默单条 promise 防 `abort` 引发 `unhandledrejection`、不缓存失败的 `openDB` Promise。
5. **五维声明式输入与静态对称冲突检测**：条件侧与观测侧正交分离、双向通配 `overlaps()` 捕获交叉冲突、`Alt` 自排除并拦截菜单栏抢焦。

### 2.3 九处“微雕级”匠心细节
- **无遮罩外点提交**（`GraphFloatingWindow.vue`）：`document` 捕获期外点保存且不拦冒泡，一次点击同时完成“保存旧节点 + 打开新节点”，离场动画期还自动 `pointer-events: none`。
- **导航卡的 XOR 方向语义与物理切换**（`GraphNavigationCard.vue`）：贴下缘自动改向上展开，箭头方向由 `panelOpensUpward !== (activePanel === 'navigation')` 决定；拖拽期关 `left/top` 过渡保证 1:1 跟手，松手再启 `0.25s ease` 磁吸。
- **右对齐渐变面包屑**（`Dock.vue`）：永远保住当前层级、用 `mask-image` 柔化隐没左侧祖先，悬停平滑展宽。
- **边生长“先算终态再同帧归零”**：消除 1 帧闪烁的同时保证最终边宽与箭头裁剪精准。
- **50ms 可中途改靶（`retarget`）的拾取滑行** + 取消弹性回位。
- **`CanvasFeedback` 双层 DOM 变换解耦**：外层 `translate3d` 随画布模型坐标重投影，内层 `span` 独立向上浮散。
- **视觉与物理同源**：背景点阵步长 = 引擎 `unitDistance (42)`；工具栏 `<kbd>` 仅悬停浮现（Calm UI），按钮点击后主动 `.blur()` 防空格误重触发；`cy_popper` 整数像素对齐防模糊。
- **自研硬件时间戳平移探针**（`dev/pan_latency.ts`）：用 `getCoalescedEvents()` 拆分主画布与点阵耗时、测实时欧氏滞后。
- **先锋级 AI-Native 治理体系**：14 份分层 `AGENTS.md` + 借鉴 Dijkstra EWD 论文的“分层森林图 DSL” + 227 术语全量验真脚本 + 隐私脱敏的 `phone_dev.sh`（虽无 CI 门禁导致局部漂移，但理念极先进）。

---

## 三、宏观产品张力与感性体验短板

在真实打开应用使用它时，以下体验断层比单个代码 Bug 更直接影响第一印象：

1. **“核心认知灵魂”在线上完全不可达**（`🤝` · `[U10]`）：`Graph.vue` 根本没挂载 `GraphModeSelector.vue`；已注册的 `deconstruct` 无任何按钮/快捷键入口；`induce` / `internalize` / `diverge` 停在旧 `operation_controller.ts`（UI 传空数组 `[]`，且全仓从未创建 `commonLayer`）；`orbit` / `path` / `adjust` 与 339 行 `selection` / `box_selection` 零生产调用；`fold` 被 `visible: false` 隐藏。
2. **最致命的视觉语义缺失——抽象节点与原子节点长得一模一样**（`📐`）：`class_mapper.ts` 已打出 `node-abstract` / `node-atomic` / `node-reference`，但 `cy_style.ts` **零对应样式**，用户肉眼完全看不出哪个节点可双击钻取子图。
3. **对比度不足与视觉层级倒挂**（`📐`）：
   - 暖杏色便签窗（`#ffb578`）配 12px 白字（`#ffffff`）对比度仅 **1.73:1**（WCAG AA 需 ≥ 4.5:1）；
   - 实节点文字默认 `text-opacity: 0.6`（~3.3:1），沟通节点叠乘 `opacity: 0.5` 后仅 0.3 透明度（**~1.7:1**）；边 `#ccc` 在 `#f8fafc` 上仅 **1.54:1**；
   - 0/1 度节点字号 `11px` / `15px` 竟然小于固定 `16px` 的**边标签**，主次倒挂。
4. **冷启动 14.1 MB 字体阻塞与 `monospace` 回退**（`🤝` · `[B02]`）：空画布 JS+CSS 共 230 KB，却拉取 14,129,688 字节未子集化思源黑体（大 60 倍）；且 `cy_style.ts` 与 `GraphFloatingWindow.vue` 回退字体错写为 `monospace`、无 `document.fonts.ready` 重绘。
5. **感官“暗刺”与跨设备摩擦**：
   - `render_hardware.ts` 仅豁免 NVIDIA / Radeon RX|PRO|VII，导致**所有 Apple Silicon Mac（M1–M4）、Intel Arc、Firefox/Safari 及 iPadOS** 每次开页都弹“非独显掉帧”蓝条（且直接盖住红色错误条）；
   - 滚轮缩放数字永远滞后一拍；双击钻取前先闪一下浮空窗；`Esc`/右键把子状态直接踢出工具；触屏与键盘 Tab 下导航面板的重命名/删除按钮纯 `:hover` 隐身；`index.html` 的 `initial-scale=0.9` 把 24–26px 按钮进一步压小，且画布缺 `touch-action: none`。

---

## 四、全仓实锤 Bug 根因全景图（去重聚类为 32 个根因簇）

> 以下按**六大系统板块**归并了双模型发现的全部 115+ 处具体缺陷，并标注每个簇对应的 Astra 编号（`[R01]` 等）与实测证据，方便按根因“一锅端”修复。

### 板块 A：数据一致性、并发、导入导出与持久化（高危数据丢失核心区）

| 优先级 | 根因簇与来源 | 关键源码位置 | 核心失效机制与实测证据 | 最小根治方向 |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | **A1 · 同图并发写入静默丢更新 & 队列外 TOCTOU** `🤝` `[R01, R08, R14]` | `useGraphOperation.ts:128-143`<br>`apply_batches.ts:109-124`<br>`useNavigation.ts:205-299` | 进 `serialQueue` 前捕获旧 `graphView` 打包进 `batch.graph`，而引擎 `apply_batches.ts:120` 读 `latestGraphs ?? batch.graph`（信旧快照而非 `newRegistry.get(id)`）。**实测**：同图并发 `add A` + `add B` 双双成功却丢掉 A 且后续 Undo 报 `NODE_NOT_FOUND`；并发 `rename` 抹掉 `add`；Chrome 快点两条连边/两次删除/折叠均丢更新；并发 `goToGraph(B)+deleteGraphTree(B)` 绕过守卫删掉当前活跃根图；并发建同名根图绕过重名校验。 | 引擎 `inGraph` 批改读 `newRegistry.get(id)`（长远去掉 `batch.graph` 字段）；把所有读依赖校验、构批与活跃根检查移入 `serialQueue` 内原子执行。 |
| **P0** | **A2 · 导入链路五连洞：Undo 覆写新图 / 画布不刷 / 抢点跳警告 / 刷新失败覆写新盘 / 绕过单图校验投毒** `🤝🧪` `[R03, R04, R05, R09, R10, R22]` | `import_graphs.ts:128-302`<br>`useLifecycle.ts:99-124`<br>`GraphImportDialog.vue:61-147`<br>`graph_registry.ts:19-21` | ① 导入后未清 `operationLog`/`redoStack`，**三浏览器实测**：重命名后导入覆盖再按 `Ctrl+Z`，整张导入图被旧快照抹除！② `registerAllGraphs` 原地 `Map.set`，不触发 `shallowReactive`，导入后画布与面包屑仍停在旧图。③ 选文件立即启用“确认导入”，`File.text()` 预检未完抢点确认直接绕过覆盖警告写盘。④ 写盘成功但回读失败报 `storage-failed` 却留旧内存可写，下次普通编辑抹掉新盘。⑤ 导入与启动只跑 `validateRegistry`，不检 `GraphData` Schema 与单图结构不变量，残缺 `cognitiveState` 或 `JSON null` 入库后致下次启动 `onMounted` 未捕获崩溃；无父 `subgraph` 亦被接收成不可导航孤图。 | 预检完成前禁用确认并绑定版本确认；导入前对每张图做完整 Schema 解码 + `checkInvariants` + 根可达校验；写盘后整体替换新 `Map` 引用、刷新 `graphPath` 并清空受影响撤销栈；发布态不确定时置只读阻断写入。 |
| **P0** | **A3 · 跨标签页静默覆盖 / 导出撕裂缺子图 / IDB 连接僵死** `🤝🧪` `[R02, R06, R07, R15]` | `indexed_db.ts:117-168`<br>`export_graphs.ts:55-118`<br>`graph_store.ts:207-240`<br>`useNavigation.ts:181-202` | ① **三浏览器实测**：双标签编辑同根，Tab2 无版本校验直接抹掉 Tab1 已保存内容；Tab2 切换到 Tab1 新建根图时 `loadGraphToView` 读盘却不写回本页 `graphRegistry`，致 `graphView === null`、导航卡消失且旧图残留在画布。② 导出脱离串行队列跨多事务两遍读盘，**实测**并发新增子图 H 时导出返回成功但 JSON 只含指向缺失 H 的根图（重导报 `TREE_REFERENCE_UNRESOLVABLE`）。③ IDB 连接缺 `blocking`/`terminated`/`blocked` 回调，三浏览器升级 v2 全阻塞，连接被系统终止后永久报 `unavailable`（且 `tx.abort()` 无状态保护）。 | 每图引入 revision 并在单读写事务内 CAS 校验 + `BroadcastChannel` 通知；导出改为单只读事务一次性快照并自检；IDB 补全 `blocking`/`terminated`/`blocked` 自愈重建。 |
| **P0** | **A4 · 启动异常态 UI 彻底死锁 & 建/删根图忽略失败** `🤝` `[R11, R16, R19]` | `useLifecycle.ts:121-183`<br>`useNavigation.ts:205-299`<br>`GraphNavigationCard.vue:178-183` | `baseValidationResult !== null` 或存储不可用且无 `lastActiveRootId` 时，`ensureWorkspaceRoot` 不找已有健康根图而是强建 `"新图谱"` 并忽略失败返回幽灵 ID → `graphView === null` → `GraphNavigationCard` 因 `v-if="hasCurrentGraph"` 消失，用户失去一切切图/导出/导入修复入口（清 `localStorage` 刷新也会凭空多造空根图）。此外删根图失败仍清掉 `lastActiveRootId`；修复后 `baseValidationResult` 清理不同步清空旧 `lastValidationResult`。 | `ensureWorkspaceRoot` 优先选已有健康根图并传播错误；即使 `graphView === null` 也保留恢复/导入外壳；仅在写库成功后改偏好。 |
| **P0** | **A5 · 删除抽象节点跨图误删别棵树子树** `🧪` `[G12]` | `delete.ts:123-142`<br>`delete_abstract_node.ts:64-140` | `delete.ts` 仅传 `nodeId` 不传 `graphId`。**三浏览器实测**：根 G 与根 J 各有 ID 为 `shared` 的抽象节点时，在 J 点删该节点，引擎命中 G 并递归把 G 及其子图 H 从 IndexedDB 彻底删光，J 纹丝不动且返回成功。 | `deleteAbstractNode(registry, graphId, nodeId)` 显式绑定目标 `graphId`，校验归属后再递归。 |
| **P1** | **A6 · 撤销栈跨树污染、缺失目标静默跳步与错跳他树** `🤝` `[R12, R13, R20, R21]` | `graph_store.ts:359-576, 708-732`<br>`useNavigation.ts:265-275` | 在根 A 重命名根 B 会记进 A 的撤销栈；删 B 后在 A 按 `Ctrl+Z` 静默跳过缺失目标却推进游标；重做抽象删除时因无 `add_graph` 提示会错跳到注册表首个不相关根图且不清空撤销栈；`undo` 绕过重名校验；空 `inGraph` 批也会抹掉 `redoStack`。 | 日志条目绑定所属根 ID；未记录删除使依赖历史失效；目标缺失时原子失败不移游标；回退路径取祖先链最深存活节点。 |
| **P1** | **A7 · `operation_controller.ts` 遗留断残与跨树 `commonLayer`** `🤝` `[R17, U10]` | `operation_controller.ts:22-162`<br>`GraphModeSelector.vue:23-36` | `findCommonLayer` 全局取首个 `commonLayer` 不校验是否属当前根树（**实测**把树 B 节点内化进树 G 的 `commonLayer`）；而正常前端从未创建 `commonLayer` 致必抛错；绕过 `useGraphOperation` 与 `semantic_gate` 且静态闭包旧 store 引用。 | 彻底迁入 `feature-tools/tools/cognition/` 并按当前根子树解析目标层。 |
| **P2** | **A8 · 批重排与序列化异常未兜底** `🤝` `[R18]` | `operation_batches.ts:20-32`<br>`commit_graphs.ts:39-44` | `splitOperationsIntoBatches` 永远把 `graphLevel` 提到 `inGraph` 前，混合 `[delete_node, delete_graph]` 会倒置报 `DELETE_GRAPH_NOT_EMPTY`；`commitGraphs` 未 `try/catch` `JSON.stringify` 违背 `WriteResult` 契约。 | 按相邻同类分组保留原顺序；包裹序列化异常返回 `{ ok: false, reason: 'unknown' }`。 |

---

### 板块 B：纯函数图引擎核心、规则、编排与几何数学

| 优先级 | 根因簇与来源 | 关键源码位置 | 核心失效机制与实测证据 | 最小根治方向 |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | **B1 · 虚节点邻居数默认规则漏判边归属，普通建图即阻断** `🤝` `[G08]`（联合定级 **P0**） | `preferences.ts:88-122`<br>`preference_rules_table.ts:27-31` | 遍历全图 `graph.edges` 时**从未过滤非邻接边**！只要图里存在 ≥2 条以任意虚节点为 `source` 的边（哪怕全连向实节点），**所有孤立虚节点**均被判邻居数 ≥2；因该规则默认开启且为 `error`，普通用户添加第 3 个虚节点即被彻底拦死（零单测覆盖）。 | 首行加 `if (edge.source !== nodeId && edge.target !== nodeId) continue` 并补单测。 |
| **P0** | **B2 · Phase-1 静态校验 vs Phase-2 逆元脱节 & 合法批不可撤销** `🤝🧪` `[G03, G04, G28]` | `apply_batch.ts:99-125`<br>`apply_batches.ts:120-147`<br>`create_reversal_in_graph.ts:91-225` | Phase 1 对全批静检初始图、Phase 2 逐条跑逆元钩子。**841 对矩阵实测**：243 对抛未捕获异常（其中 219 对关日志时反报 valid！）、32 对合法前向批（如 `[move_node(A), delete_node(A)]`、`[update_edge, delete_edge]`）生成的逆元批 `[add_node, move_node]` 回放直接报 `NODE_NOT_FOUND` 卡死历史栈；同批 `[add_node(A), delete_node(A)]` 绕过重 ID 校验后 `undo` 必崩；`expand_dependency` 无折痕、`move_node` 无原坐标、级联删同图引用节点均在记日志时抛错。 | 在演进的工作态上逐条预校验并保持逆元子批边界（或支持顺序工作态校验）；无操作/缺坐标显式合法化或预检拒绝。 |
| **P0/P1** | **B3 · 图级操作、度数、逆元保真、可变外泄与 `applyBatch` 缺口** `🤝🧪📐` `[G01, G02, G05, G06, G07, G10, G25, G29, G30]` | `graph_level.ts:34-73`<br>`execute_operation_in_graph.ts:73-325`<br>`create_reversal_in_graph.ts`<br>`apply_batch.ts:154-158`<br>`apply_batches.ts:240` | ① `add_graph` 不检 ID 已存在静默覆写满图且 `undo` 直接删掉它（`G01`）；② 删不存在图的 `delete_graph` 逆元反向凭空造出图且信任入参旧骨架（`G02`）；③ `update_edge` 改端点/先边后点不更新 `degree`（`G05`）；④ `delete_node`/`deleteGraphTree` 逆元丢 `foldedDependencies`、重折叠逆元硬发 `expand`（`G06`）；⑤ 跨图引用改标签不穿透源节点，同图改源后撤销引用反向把旧标签写回源节点（`G07`）；⑥ `apply_batches.ts:240` 索引 0 错配缺第二个 `?.` 抛 `TypeError`（`📐`）；⑦ `applyBatch` 非 `dryRun` 硬写 `issues: []` 吞掉告警（`G10`）；⑧ 载荷与 `searchNodes` 返回浅拷贝可无写入改脏已提交图和日志（`G25`）；⑨ 删/移撤销不保数组顺序（改变搜索首项）与历史 `updatedAt`（`G29, G30`）。 | `add_graph` 判重、`delete_graph` 从 `registryBefore` 构逆元；受影响节点 `degree` 按终态边集重算；逆元补齐折叠态、源快照、顺序/时间戳；补全 `?.graph?.id` 与 `issues` 透传；事务边界深拷贝。 |
| **P1** | **B4 · `induce` 归纳四连伤** `🤝` `[G15, G16, G17, G27]` | `induce.ts:104-436` | ① 带原 `degree` 迁入再重放 `add_edge` 致抽象节点与全部迁入节点**度数翻倍**（半径暴涨），碰撞还按 0 度算；② 父图新边硬写 `source: abstractId` 静默**反转入边方向**并丢边标签；③ 归纳已有抽象节点不更新其子图 `parentGraphId` 断链；④ 传 `[A, A]` 静默返回空成功 `{ batches: [], issues: [] }`。 | 迁入/新建节点 `degree` 归零由边重算；保留原边方向与标签；同步更新嵌套子图 `parentGraphId`；入参去重校验。 |
| **P1** | **B5 · `internalize` 内化端到端必崩** `🤝` `[G03, G18]` | `internalize.ts:175-336` | 选相邻两点重复发 `delete_edge` 撞碎逆元（连仓库自家混合 fixture 跑进 `applyBatches` 都崩在 `int-K1Ref`！）；抽象节点只走一层、不删原 `childGraph` 留僵尸、保留 `childGraphId` 致跨树报错、同选父子重复 `add_node`；`while (true)` 无重试上限且递归缺 `visited`。 | 边删除去重；真正递归处理并决定子图回收/清 `childGraphId`；给散点循环加最大重试上限；补端到端 `applyBatches` 测试。 |
| **P1/P2** | **B6 · `deconstruct` 碰撞/互锁 & `diverge` 错图/漏检** `🤝🧪` `[G14, G19, G20, G26]` | `deconstruct.ts:118-159`<br>`diverge.ts:145-391` | ① `deconstruct` 用弧长 $R = nu/\pi$ 代弦长 $u/\sin(\pi/n)$，**$n \ge 7$ 邻居数学上必然重叠**（$81.21 < 84$）；且拆解相邻两节点后双向沟通引用互锁导致双方都无法直接删除（报 `TREE_REFERENCE_UNRESOLVABLE`），拆解引用邻居还会生成非法 `ref→ref` 链。② `diverge` 查找 peer 图时匹配“任意一端”而非“缺失端”，遇同名兄弟图直接失败（`G19`）；本地启发节点零碰撞检测，直连虚节点漏过语义边型校验（`G26`）。 | 拆解半径改用弦长公式、解引用邻接 ref、删节点支持跨图清理沟通引用；`diverge` 仅按缺失端搜 peer 并补碰撞与边型检查。 |
| **P1/P2** | **B7 · 图论规则盲区、哈希碰撞与爆栈** `🤝🧪` `[G09, G11, G13, G21, G22]` | `structural.ts:103-123`<br>`structural_semantics.ts:24-100`<br>`tree.ts:100-130`<br>`search.ts:85-101` | ① `validateRegistry` 不检 `childGraphId` 环，成环后 `deleteAbstractNode` 栈溢出（`G13`）；② `searchNodes.buildGraphPath` 无 `visited`，遇父环死循环 OOM（`G21`）；③ `validateRealDirectedCycle` 递归 DFS 在 22,000 节点无环链上爆栈（`G22`）；④ `validateVirtualNodeEdgeType` 任一端为引用即 `continue`，放行虚节点用实有向边连沟通节点（`G09`）；⑤ 重边键用 `|` 拼接，`("a","b|c")` 与 `("a|b","c")` 碰撞误报（`G11`）。 | 独立校验 `childGraphId` 环；`search` 加 `visited`；环检测改显式栈/Kahn 拓扑；两端点独立判虚；重边改二维 `Map<string, Set<string>>`。 |
| **P2** | **B8 · 几何、碰撞与排布数学盲区** `🤝📐` `[G23, G24]` | `collision.ts:115-191`<br>`placement.ts:28, 217-246`<br>`layout_parameters.ts:18-27`<br>`adjust.ts / path.ts / orbit.ts` | ① `NaN` / `Infinity` 坐标让 `<` 恒假从而绕过全部碰撞校验，`add_node` 亦不检有限性（JSON 序列化后成 `null`）；② 配置的 `collisionGap = 2` 从未生效，圆心距恰好等于半径和时不报碰撞；③ `distributeOnTiers` 在 `center.radius < maxSatR`（如虚拟中心 `r=0`）时第 0/1 层卫星互相穿透 58 单位（`📐`）；④ `pathLayout` 实际校验星型而非路径。 | 碰撞边界强检 `Number.isFinite` 与正半径并统一加 `collisionGap`；`D0 = Math.max(center.radius, maxSatR) + maxSatR + unitDistance`。 |

---

### 板块 C：输入捕获、分发与快捷键/焦点边界

| 优先级 | 根因簇与来源 | 关键源码位置 | 核心失效机制与实测证据 | 最小根治方向 |
| :--- | :--- | :--- | :--- | :--- |
| **P0/P1** | **C1 · 悬浮 UI 与模态框的指针/键盘双重穿透** `🤝🧪` `[I01, I02]` | `event_capturer.ts:113-175, 265-288, 381-388`<br>`GraphImportDialog.vue:82-97`<br>`GraphExportDialog.vue:43-58` | ① `samplePointer` 仅凭画布矩形判 `inside` 不看 `event.target`，鼠标滑过工具栏/导航卡继续穿透触发背景悬停与幽灵预览，**Chrome 实测**：在节点按下、拖 5px 到工具栏上方松手仍触发 Delete 删节点，甚至在工具栏下建出草稿！② 导入/导出弹窗获焦时根元素是 `<div>`，`window` capture 先吞键——**三浏览器实测**：打开导入框时按 `Ctrl+Z` 直接撤销背后画布，`Esc` 同时重置活跃工具，`Ctrl+K` 切走搜索，`Tab` 逃出弹窗。 | 非持锁手势下通过 `event.target` / 顶层命中区分覆盖层与画布；模态打开时暂停画布与导航全局快捷键，启用焦点陷阱与 `inert`。 |
| **P1** | **C2 · 点击识别、切工具与多指/平移竞态（三种非正常误删）** `🤝🧪` `[I03, I04, I05, I12]` | `event_capturer.ts:26-27, 81-145, 313-340`<br>`viewport.ts:124-136` | **Chrome 实测复现**：① 绕圈拖出 360px 再回原点松手仍触发删节点（违背注释，仅算起终点距）；② 在 Default 按住节点未松时按 `D`，松手派发 `click` 给新激活的 Delete 直接删点；③ 触控第一指按住节点，第二指按下并抬起直接完成第一指点击删点；④ 拾取节点或加点预览中键平移，因先算模型坐标后移相机，220px 平移后节点永久偏离指针 220px。 | 任意中间点越界即锁死 `dragged` 标记；`press` 绑定工具/图/激活代际；严格按 `holderPointerId` 过滤他指；先移相机再采样模型坐标。 |
| **P1/P2** | **C3 · 修饰键、IME、Abort 顺序与工具覆盖契约冲突** `🤝📐` `[I06, I11]` | `event_capturer.ts:160-231, 455-477`<br>`input_state.ts:65-159`<br>`binding_dispatcher.ts:42-70` | ① 未对账原生 `ctrlKey/altKey/shiftKey`、忽略 `Meta` 与 `isComposing`，**Chrome 实测**：`Meta+D` 触发 Delete，拼音组合态 `E` 触发 Move，macOS `Cmd+Z` / `Ctrl+Shift+Z` 不可用；② `handleAbort()` 在 `clearModifiers()` 之前派发 `abort`（`📐`），`Alt+Tab` 失焦时 `modifiers='alt'` 令默认 `abort` 绑定被静默吞掉；③ 严格互斥 + 全局先扫描锁死 `Esc`/右键，违背工具层“内层覆盖外层”契约，使多步工具无法仅取消当前步。 | 对账原生修饰位、支持 `Meta`、跳过 `isComposing`/`keyCode===229`；`abort` 改先清修饰键或通配；分发改为由内向外作用域冒泡。 |
| **P1/P2** | **C4 · 静止光标命中陈旧、缩放滞后与气泡裁切** `🤝` `[I07, I08, I09, I10]` | `event_capturer.ts:417-436`<br>`input_wiring.ts:65-94`<br>`global_bindings_of_canvas.ts:46`<br>`viewport.ts:139-235`<br>`hint_badge.ts` / `feedback_core.ts` | ① `recomputeHit()` 与 `capturePointer()` 在生产中零调用，悬停节点按 `D` 不亮红框、Undo 删点后命中仍指死 ID；② 失焦时 `HintBadge` 残留旧坐标（`I08`），且 `HintBadge` 硬编码 `form:'press'` 致全 `click` 工具失效（`📐`）；③ 滚轮同步读缓动前 `getZoom()` 气泡永远显示旧值，且大 delta 甩动使 `virtualZoom` 过冲形成死区；④ 提示与反馈无视口边界钳制且 `z-[60]` 被 `z-999` 遮挡。 | 投影/切工具/相机变化后主动重算并重放悬停；失焦隐藏提示、`HintBadge` 适配 `click`；缩放气泡读目标 `virtualZoom` 并限制单次超调；抬高 z-index 并做视口钳制。 |

---

### 板块 D：Cytoscape 渲染、视图生命周期、动效分层与性能

| 优先级 | 根因簇与来源 | 关键源码位置 | 核心失效机制与实测证据 | 最小根治方向 |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | **D1 · 视图重挂载/HMR 必崩 & 异步卸载资源泄漏** `🤝` `[V01, V02, V03]` | `Graph.vue:44-49, 136-160, 243-248`<br>`mediator.ts:77-190, 236-243`<br>`useRenderer.ts:247-321`<br>`canvas_feedback.ts` / `viewport.ts` | ① **Chrome 实测**：路由离开再返回，`mediator.registerAll` 因单例重复 ID 直接抛错；即便绕过，`useRenderer` 仍闭包旧的已置空 `containerRef` 致 0 画布白屏。② `onMounted` 三次 `await` 缺存活守卫，早卸载后仍挂载 20 条全局绑定与投影 watcher。③ 卸载时未销毁 `HintBadge`（`document.body` 残留 `"?"`）、未清理活跃 `CanvasFeedback`、未重置 `viewport` 平移态（残留 `lastPan`）。 | 视图级资源与单例解耦或配对完整 `dispose()`；`renderer.mount(el)` 每次绑定现容器；`onMounted` 加代际守卫。 |
| **P0/P1** | **D2 · 声明式样式层冲突、泄漏与动画断裂** `🤝📐` `[V07, V08]` | `graph_view_projection.ts:38-44`<br>`useRenderer.ts:323-334, 544-550, 653-674`<br>`add_edge.ts:53, 282, 369`<br>`move_node.ts:249-252` / `delete.ts:84-85`<br>`effect_definitions.ts:120-201` | ① `'graph-size'` 永久驻留 `styleDeclarations`，**Chrome 实测**：拖拽把两节点间距从 600 缩到 170，数据边宽已是 4px，但 `replayDeclaredStyles()` 立刻覆写回 1px 直至松手才跳变。② `add_edge` 另起 `'add-edge-size'` 且**永不撤销**，永久泄漏全图声明（`📐`）。③ 移动沟通节点后 `picked.node-clear` 硬写 `opacity:1` 且不撤 `'move'`，半透明节点永久变实。④ `useRenderer` 移除属性无视 `motion` 且 `delete`/`add_edge` 单 owner 覆写秒杀 90ms 淡出；`selected.node-clear` 配 `danger:true` 反向亮红（`📐`）。 | 尺寸补间结束后释放内联样式交还 stylesheet；统一或清理 `'add-edge-size'`；渲染层原生支持属性移除补间，彻底淘汰手写 `*-clear` 变体。 |
| **P0/P1** | **D3 · 高频热路径性能悬崖（30,015 次样式写 + 3 万点阵）** `🤝📐` `[V09, V10]` | `useRenderer.ts:330, 724-741`<br>`add_node.ts:248-271`<br>`move_node.ts:193-200`<br>`feedback_core.ts:106` | ① **Chrome 500 节点实测**：仅 15 次 `pointermove` 触发了 **15 次全图 `cy.json`、15 次 `cy.resize()`（逐帧重建全屏 Canvas 缓冲并双倍重绘点阵）、30,015 次样式写入**，单次派发耗时 33.3–53.5ms！② 任何样式重绘都会重画全屏点阵，且 `minZoom=0.2` 下无 LOD 单帧跑 **30,000–52,500 次 `arc+fill`**（`📐`）；③ 滚轮每次触发 `void root.offsetWidth` 强制同步回流（`📐`）。 | 删除 `syncFromGraphData` 中的 `cy.resize()`；预览按 rAF 合并且做增量局部更新（`move_node` 复用免克隆工作图）；点阵改离屏 `createPattern` 或按缩放倍增步长 + 单 path 批绘。 |
| **P1/P2** | **D4 · Popper 漂移/出屏、渲染命名空间合并、跨图动画与 WebGL 泄漏** `🤝🧪` `[V04, V05, V06, V11, V12, V13]` | `cy_popper.ts:25-136`<br>`cy_element_mapper.ts:73-110`<br>`Graph.vue:115, 169-225`<br>`render_hardware.ts:56-66` | ① **Chrome 实测**：右缘节点 `x=1170` 弹窗开在 `x=1212..1412` 彻底出屏却获焦；边端点移动后边浮空窗纹丝不动；6 行换行窗高涨 68px 箭头漂移 34px；异步 `computePosition` 销毁后仍写回 DOM。② 同图节点与边同 ID 在 Cytoscape 融合为一个元素（`V11`）。③ 搜索 300ms 定位动画与 1.2s 高亮在切图后继续跑并高亮新图无关同名节点（`V12`）。④ `render_hardware` 未调 `WEBGL_lose_context` 泄漏上下文、忽略“不再显示”仍执行检测、把 `null` 强转 `"null"` 且误报全部 Mac/Firefox 用户。 | Popper 监听边端点与自身 `ResizeObserver`、加序列号防晚回写、自动平移入视口或允许边缘回退；渲染 ID 按图/类型命名空间隔离；切图立即停动画清定位定时器；检测前先查 `dismissed` 并显式 `loseContext()`。 |

---

### 板块 E：工具状态机与 UI 组件交互

| 优先级 | 根因簇与来源 | 关键源码位置 | 核心失效机制与实测证据 | 最小根治方向 |
| :--- | :--- | :--- | :--- | :--- |
| **P0/P1** | **E1 · 浮空窗跨图写错节点、离场打字崩溃、空标签旁路与草稿丢失** `🤝🧪` `[T01, T06, T07, U01, U03]` | `GraphFloatingWindow.vue:47-53, 103-264, 309-402`<br>`default_tool.ts:169-211`<br>`add_node.ts:138-216` | ① **Chrome 实测**：未关窗切图到含同名节点的新图后按回车，直接用旧图快照（连坐标和旧 `graphId`）覆写新图节点（`T07`）！② 关窗 100ms 离场动画期间打字抛两次未捕获 `TypeError`（`U01`）。③ 编辑已有节点跳过 `EMPTY_LABEL` 可保存空名，且无改动也造空撤销记录。④ 新建草稿再点空白丢输入（点碰撞区更会销毁画布占位），异步保存完成无条件清掉新草稿，快切目标击穿 `confirming` 防重锁；取消非法草稿遗留错误条。⑤ Firefox/旧 Safari 不支持 `[field-sizing:content]` 且缺 `Shift+Enter`/`Cmd+Enter`。 | 切图/版本变化立即关窗并使离场元素 `inert`；保存按 `(graphId, id, generation)` 校验并只打补丁字段；编辑复用空标签校验；为草稿加唯一代际并锁定重复落点。 |
| **P1/P2** | **E2 · 工具状态机失步（Undo 脏指、触控旧位、禁边残留、跨工具误关）** `🤝🧪` `[T02, T03, T04, T05, T08]` | `move_node.ts:125-178`<br>`add_edge.ts:169-287`<br>`deconstruct.ts:76-98`<br>`preview_add_edge.ts:86, 122-146` | ① Undo 删掉正拾取或已选源节点时，`move`/`add_edge` 滞留脏状态甚至 Redo 后幽灵复活；② `move` 触控点按放置（无前置 `pointermove`）忽略落点坐标、提交上一次渲染坐标（`T03`）；③ `add_edge` 悬停跳语义门禁、点禁边被拒后画布仍挂着成功态预览边（`T04`），且固定假终点 ID `__add-edge-preview-end` 可与真实节点撞 ID（`T08`）；④ `deconstruct` `await` 后无条件 `deactivate()` 误关用户刚切走的新工具；各工具均缺异步防重锁。 | 历史替换同步重置受影响工具；`placeAttempt` 消费按压坐标；悬停与点击共用无副作用合法性检查并在拒绝时清预览；工具异步提交加代际与并发锁。 |
| **P1/P2** | **E3 · 通知遮挡、IME 误提交、窄屏裁切与折叠搜索死胡同** `🤝` `[U02, U04, U05, U06, U07, U08, U09]` | `Graph.vue:270-326`<br>`NotificationPanel.vue:80-99`<br>`Toolbar.vue:1-12`<br>`NavigationPanel.vue` / `SearchPanel.vue` / `Dock.vue` / `GraphNavigationCard.vue` | ① **Chrome 实测**：三个 `NotificationPanel` 全在 `y=20, z=998`，后挂载的硬件提示与工具条完全盖死红色错误面板，空标签叠两张红条；② 重命名/新建/搜索未判 `isComposing`，拼音选词按回车直接提交或跳转，重命名连击产重复历史，按 `Esc` 冒泡关整面板；③ 375px 窄屏下 `FixedToolbar`（Delete/Move）飞出右边界且撑宽文档至 459px；导航卡增长/改字号未监听 `ResizeObserver` 与溢出重测、低屏上弹顶部出屏不可滚；④ 搜索列出已折叠元素点击无反应且展开后延迟亮起（`U09`）；`useDragPosition` 窄屏负坐标与多指劫持、`useAutoFade` 漏清定时器。 | 合并为单一顶部堆叠通知宿主并去重双通道；全输入框补 IME 守卫与提交锁；工具栏双组统一参与流式布局换行/紧凑适配；搜索过滤折叠项或点击前自动展开。 |

---

### 板块 F：构建交付、脚本治理与测试盲区

| 优先级 | 根因簇与来源 | 关键源码位置 | 核心失效机制与实测证据 | 最小根治方向 |
| :--- | :--- | :--- | :--- | :--- |
| **P0/P1** | **F1 · 生产包泄漏 dev 工具、14.1MB 字体、404 白屏与依赖/Node 漂移** `🤝📐` `[B01, B02, B12]` | `main.ts:5-8`<br>`main.css:5-11`<br>`vercel.json` + `router/index.ts`<br>`package.json` / `tsconfig*.json` | ① 生产 JS 明确打入 `bootstrapDevTools`、`panLatency`、测试图数据，且对每个线上用户挂载 3 个 `window` capture 指针监听器；② 空画布拉取 14.1 MB 字体；③ `vercel.json` 重写全路径但 Router 无 catch-all，子路径白屏（`📐`）；④ `frontend/package.json` 写支持 Node 20.19，但锁定的 `pnpm@11.4.0` 在 20.19 直接挂于 `node:sqlite`；未声明 `"@my-project/graph-engine": "workspace:*"` 且双端 `noUncheckedIndexedAccess` 不一致、`tailwindcss` 误放 `dependencies`、缺只读 `lint:check`。 | `if (import.meta.env.DEV)` 动态导入 dev 模块；字体按 `unicode-range` 分片子集化；补 Router catch-all 与 `workspace:*`；统一 Node 最低版本要求为 `>=22.13`。 |
| **P2** | **F2 · 跨平台测试与 5 个治理脚本全线暗伤** `🤝🧪` `[B03–B11]` | `storage_boundary.test.ts`<br>`scripts/*.py` & `phone_dev.sh`<br>`dev/bootstrap.ts` & `pan_latency.ts` | ① Windows 下路径分隔符致 `storage_boundary.test.ts` 双挂、`check_architecture_paths.py` 37/59 误报（WSL2 全绿）；② `update_term_dates.py` 漏 `-c core.quotepath=false` 识别不了中文暂存路径、缺 `encoding="utf-8"`、且 `read_agents_section` 边界错判可误暂存无关 diff；③ `format_architecture_blocks.py` 切片吃字符（`├──alpha`→`├── lpha`）且 `AGENTS.md` L321–325 自身已漂移；④ `check_dev_terms.py` 缺表/转义 `|` 静默通过；⑤ `phone_dev.sh` `ADB` 失败静默退出；⑥ `bootstrap` 半途失败留永久残图、`pan_latency` 失焦后持续采样且历史无上限。 | 路径统一 POSIX 归一化；Git 读取用 `-z` 字节流；给 `format_architecture_blocks.py` 加非空白字符守恒断言；引入 GitHub Actions 跑双 OS 门禁。 |
| **结构性** | **F3 · 测试套“绿灯幻觉”16 大盲区** `🤝🧪` `[Q01–Q15]` + `diverge.test.ts` | 全仓 83 个测试文件 | ① **零 Vue SFC 挂载**（`vitest.config.ts` 未挂 Vue 插件，Teleport/离场过渡/焦点/事件顺序全裸奔）；② **逆元测试只查数量**（不查标签、位置、折叠态与顺序）；③ **引擎组合测试不喂给 `applyBatches`**（自家 `internalize` fixture 一真跑就抛错）；④ **并发测试只测不同图**；⑤ **`diverge.test.ts:50-64` 安慰剂测试**（标题测 `ref→ref` 拒绝，入参却是两知识节点且断言 0 错）；⑥ **Mock 编出不可能分支**（`add_edge.test.ts` 强行 mock 已有重边预览成功、`move_node.test.ts` 预置预览点等于断言落点掩盖 `T03`）。 | 补 Playwright 关键路径 E2E（导入撤销、并发、工具手势）；为引擎补“组合→执行→逆元回放→全字段深度相等”属性测试；修掉安慰剂与假分支测试。 |

---

## 五、跳出单个 Bug：六大系统性架构杠杆点

如果逐条打补丁，修完 107 条代码会越来越碎；真正高效的做法是抓住背后的 **6 个结构性杠杆**：

1. **去掉 `OperationBatch(inGraph)` 携带整图快照的设计**：只传 `graphId`，所有前置校验与批执行统一在 `serialQueue` 内对着最新 `registry.get(graphId)` 跑——**一步根治 A1、A2、A6 等十余个并发与脏快照 Bug**。
2. **统一“校验守卫口径”**：让单图 `decode + checkInvariants` 与注册表 `validateRegistry` 成为不可拆分的同一道防线，所有写入、导入、启动共用——**一步封死 A2、A4、B7 等投毒与崩溃路径**。
3. **让 `useRenderer` 支持属性移除补间，并在尺寸动画后释放 `'graph-size'`**——**一步消除 D2、D3 整组拖拽僵死、owner 泄漏与手写 `*-clear` 债**。
4. **把输入分发从“全局硬互斥优先”升级为“作用域冒泡 + 覆盖层感知”**——**一步治愈 C1、C2、C3、E1 的弹窗穿透、工具子态退出挫折与跨工具误删**。
5. **收束全域模块级单例为显式 `GraphSession` / 视图挂载作用域**——**一步终结 D1 全部重挂载白屏、异步竞态与卸载泄漏**。
6. **把规范从“靠文档自觉”交给“双 OS CI 强门禁”**：加上 GitHub Actions 跑双端 `type-check`、`test`、只读 `lint`、构建产物体积/dev 符号断言与治理脚本检查。

---

## 六、分阶段演进路线图（可直接照单执行）

### 阶段一：止血周（2–3 天，消灭所有 P0 与高体感硬伤）
1. 修复 **B1**（`preferences.ts` 加 1 行邻接边过滤）与 **A5**（`deleteAbstractNode` 传入 `graphId`）。
2. 修复 **A1**（`apply_batches.ts` 改读 `newRegistry.get(id)` + 关键读写进队）与 **A2**（导入前全量校验 + 预检完成前禁点确认 + 整表替换 `Map` + 清撤销栈）。
3. 修复 **A4**（启动优先选健康根图 + 空视图保留恢复导航）与 **F1**（`main.ts` 给 `dev/*` 加 `import.meta.env.DEV` 守卫）。
4. 修复 **D1**（重挂载幂等与容器重绑定）、**D3**（删掉 `syncFromGraphData` 里的 `cy.resize()` + 点阵 LOD/Pattern）、**E3**（统一顶部通知堆叠容器）。

### 阶段二：地基加固与质感跃升（1–2 周）
1. **引擎事务收口**：`apply_batch` 演进态预检 + 修复 `G01/G02/G05/G06/G07/G28` + 重修 `induce`/`internalize`/`deconstruct`/`diverge`，并补上 841 对级别的属性回归测试。
2. **输入与浮空窗精修**：修复覆盖层穿透、绕圈点击、切工具清 `press`、模态快捷键挂起、离场 `inert`、IME 守卫与 Popper 自适应；修正缩放气泡与 `'graph-size'` 释放。
3. **体验与交付打磨**：思源黑体分片子集化（14.1 MB → 数百 KB）+ `sans-serif` 回退；给 `.node-abstract` 加上一眼可辨的星环/双圈样式；调优暖杏色浮空窗与节点文字对比度；收窄硬件提示误报；接通双 OS CI 并补几条核心 Playwright E2E。

### 阶段三：点亮产品灵魂（最关键的破局步）
停止继续横向发明新抽象层，优先把**一条完整的核心认知闭环**推到线上真正可用：
- 把 `deconstruct`（及修好后的 `induce`）真正接到前端可见入口；
- 让抽象节点在画布上“一眼就能看出里面藏着子图”，双击丝滑钻入、用清晰可读的沟通节点承接上下文，并在子图里把虚节点一步步攻克为实节点；
- 拿它真实记录一门 30–50 个概念的主题连续用一周——真实使用一周带来的反馈精度，胜过纯靠架构推演三个月。
