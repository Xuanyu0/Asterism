# 08-持久化P2-IndexedDB与真原子性 ⏳

> **状态：已定稿**（2026-09-29）—— 规划决策已定（见 §1 / §2 的「决策项」）；**定稿硬前置已满足**：`07` 已于 2026-09-28 交付并合并回本工作树（`16d009f` / `9a7e2c0` / `318da02` / `1186d97`），其 `graph_store` 的 `skipValidate` 透传**已删除**（全仓零命中），本步不再与 `07` 争该文件。
> **权威关系**：设计以 `docs/临时文档/persistence-子架构.md`（**目标态图**）为准；本文补充进度、裁决与实施边界，不新增设计。
> **与 `09` 的耦合**：介质策略与跨类别原子提交是 `08` / `09` 的交汇点（`09` §7 的 Q2 与本步 §1 决策项的「同库」是同一问题）。

---

## 背景（转述目标态图）

### P2 要落地什么

| 阶段 | 落地目标态图的哪些部分 |
| --- | --- |
| **P2** | `medium/indexed_db.ts` + **介质策略点**；图数据与操作日志的介质切到 IndexedDB；**公开签名异步化** |

**P2 不改层结构**（只在 `medium/` 内扩）—— 这是「介质分配属于层内决定」这条设计的可视化验证。

### 完成后系统的状态

- `medium/` 下**双介质长期并存**（不是过渡）：**图数据与操作日志落 IndexedDB**，**视图状态永远留 localStorage**。
- 介质层下方因此必然**分叉成两列** → `medium/` 内部需要一个「**哪类数据用哪个介质**」的**策略点**。
- `commitGraphs` 的「近似同成同败」变成**真原子**：由**介质事务**消除 P1 如实固化的三条边界。

### 目标态图锁定的两条契约

```text
s.t. 介质访问 ⇒ 仅 §介质层
s.t. ¬(介质层引用 §数据类别层)
```

> ⚠️ 两条契约保证「介质切换只能发生在 `medium/` 内部」，但**不保证 P2 的完全局部性** —— 目标态图原文明确写「**异步化仍会穿透公开签名**」。P1 特意保持同步签名，就是为了把这次变更**收敛成一次**。

## 当前进度（截至 `07` 合并后实测）

| 项 | 状态 |
| --- | --- |
| `persistence/` 规模 | 6 源文件 **492 行** + 4 测试文件 **375 行**（步骤 05 的旧快照「427 / 226」已过期） |
| `medium/local_storage.ts` | ✅ 唯一持有 localStorage 的模块（5 个公开函数，全同步） |
| **`medium/indexed_db.ts`** | ❌ **不存在**（P2 核心产出）；全仓无 `idb` 依赖 |
| **介质策略点** | ❌ 不存在 |
| 公开签名 | ✅ 11 个值导出**全同步**（`persistence/` 内零 `async/await`） |
| 真原子性 | ❌ 无 —— `commit.ts` 以「先全量序列化、再逐条写、任一失败即回报」近似 |
| 视图状态 | 仍在 localStorage（**P2 之后也不迁**）；步骤 04 已收编为单键 `view-state` |
| 导入能力 | ❌ 不存在（`export_graphs.ts` 只有导出；`09` §6 已把「导入未实现」列为待裁决） |

## 问题背景（为什么需要这一步）

`commit.ts` 头注释如实固化的三条 P1 边界，就是 P2 要消灭的对象：

1. 写入失败返回可判别结果，调用方不推进内存状态 —— **只保护本次会话**；
2. 已写成功的条目**不撤销** → 磁盘可能留下「既非旧状态、也非新状态」的**半写态**；
3. 下次启动直接读磁盘，会把半写态**读成基线** —— 不一致被**静默合法化**。

根因只有一个：**localStorage 无事务**（`B-3`）。P1 的裁决是**不在 P1 用回滚 / 日志 / 单键批量写去模拟事务** → 真原子性必须等真正的介质事务。**这就是 P2 的全部理由。**

## 依赖与前置

- **步骤 06（统一写入口）→ 强前置** ✅ 已并入 main（`4fbfc4c`）：一次介质事务内同成同败，要求所有写入都经统一入口。
- **步骤 05 ✅ 已交付**：森林级不变量让「树 = 自洽的编辑历史单元」成立；对 P2 的影响是「日志与图数据要同库同事务」（见 §1 决策项）。
- **步骤 04 ✅ 已交付**：决定视图状态类别的键与 API 形状（P2 只保证它**不迁介质**）。
- **步骤 07（主干窗口）✅ 已交付并合并回本工作树**（2026-09-28）：`07` 删除 `graph_store` 的 `skipValidate` 透传（全仓零命中）、新增 `graph/use-case/semantic_gate.ts`（语义校验收口，**只依赖 `graph_store`、不碰 persistence**）、引擎新增 `core/rules/semantic/` 与 `whole_graph_validator.ts`（语义族撤出必经入口、改由调用方按需调用）。本步的写入路径描述以该新形态为准。

---

## 交付摘要（主体阶段）

> **状态**：`08` **主体**（`08.1` + `08.2` + `08.2c`）实现、简化、验证均已完成，**未提交**（`git commit` 待用户许可）。`08.3`（信封导入）是收尾阶段，尚未开始。

**实现范围**：46 个已跟踪文件修改 + 4 个新增（`medium/indexed_db.ts`、`medium/indexed_db.test.ts`、`tests/setup.ts`，及 `fake-indexeddb` 依赖登记）。

**契约**：[`提示词/08-持久化P2-IndexedDB与真原子性/`](../提示词/08-持久化P2-IndexedDB与真原子性/)（`08.1` / `08.2`，后者末尾含 `08.2c` 补丁节）。

**执行链**：`08.1`（@fixer）→ `08.2`（@fixer）→ 简化（@cleaner）→ `08.2c` 补丁（@fixer）→ 验证（@oracle，**通过 · 无回流项**）。

**与规划的四处偏差**（`@oracle` 判为「实现优于契约」或「正确」）：

| # | 偏差 | 性质 |
| --- | --- | --- |
| `C-1` | `persistGraphEntry` / `removeGraphEntry` **删除**（而非按 §1.3 改 Promise）；新增导出 `createGraphStorageKey` | 改单事务批写后二者必然零消费者，保留反成死代码 → 实现优于契约文字 |
| `C-2` | `persistence/index.ts` **未改动**（文件表列为「修改」） | 签名经 re-export 自然传导，无需改代码 |
| `C-3` | 保留 `MediumListResult`（§1.7 举例删除），并在 `08.2c` 迁至 `medium/indexed_db.ts` | 它是 IndexedDB `listKeys` 的返回类型、仍有消费者 |
| — | `mediator.test.ts` 既有 4 处 `as any` 顺手清零 | 为使「逐文件 eslint 0 报错」成立；行为等价、已如实上报 |

**规划外新增的一项收口**：`08.2c` 补丁 —— `@cleaner` 发现异步化**新引入**的 store 重入窗口（并发交错致注册表 lost update），以 **in-flight 串行队列**修复（恢复异步化前的「同任务内原子」语义）；另有 5 项小收口（事件槽类型对齐 / `mediator` 拒绝通道 / `MediumListResult` 归属 / `unavailable` 常量 / Firefox 配额码 `1014`）。

**两轨签名（本步核心产出）**：

| 异步轨（IndexedDB · 图数据） | 同步轨（localStorage · 视图状态） |
| --- | --- |
| `loadGraph` · `listGraphIds` · `listRootGraphIds` · `commitGraphs` · `exportGraphs` | `saveLastActiveRootId` · `loadLastActiveRootId` · `clearLastActiveRootId` · `saveNavCardPosition` · `loadNavCardPosition` |

**真原子性证据**：`commitGraphs` → 单次 `writeBatchAtomically`（单事务）；用例的失败构造经 `@oracle` 独立探针反证**有效且非空转**（`abort()` 为承重逻辑）。

**未决项与发现**：见 [`发现/08-持久化P2-IndexedDB与真原子性.md`](../发现/08-持久化P2-IndexedDB与真原子性.md)。

---

## 1. 介质切换与真原子性 ✅（已达成）

### 目标

图数据与操作日志的介质切到 IndexedDB；`commitGraphs` 借助**单库事务**获得真原子性；persistence 的**图数据侧公开签名异步化**、视图状态侧保持同步；消灭「半写态」这一整类不一致。

### 1.1 介质层：`medium/indexed_db.ts`

- 与 `local_storage.ts` 保持「**只存 `key → string`**」的同一语义 → 类别层的 JSON 序列化**零改动**；介质切换只发生在 `medium/` 内部。
- 单库 + 单 object store；键值形态与 localStorage 对应，`listKeys`（按前缀枚举）语义可平移。
- 函数命名与 `local_storage.ts` 对齐（`readString` / `writeString` / `removeKey` / `listKeys` / 事务入口 / `resetMediumForTests`），返回 Promise。

### 1.2 介质层事务入口：`writeBatchAtomically`

- 新增 `writeBatchAtomically(writes, removes): Promise<WriteResult>`：在**一个 readwrite 事务**内完成全部 put / delete，**全成或全败**。
- 命名**刻意避开**引擎的 `applyBatch` / `applyBatches`（同概念不得双名；`graph_store.ts:271` 已消费引擎侧标识符）。
- 只接收 `{ key, value }[]` 与 `string[]`，**不认识数据类别** → 契约 `¬(介质层引用 §数据类别层)` 保持成立。

### 1.3 类别层与协调层

- `categories/graph_data.ts`：`loadGraph` / `listGraphIds` / `listRootGraphIds` / `persistGraphEntry` / `removeGraphEntry` 改 async（`serializeGraphs` 是内存纯函数，**保持同步**）；介质 import 由 `local_storage` 改为 `indexed_db`。
- `categories/view_state.ts`：**零改动**（继续 `local_storage`，5 个函数保持同步）。
- `coordination/commit_graphs.ts`：`commitGraphs` 改 async，内部改用 `writeBatchAtomically` → **真原子**；`commitGraphs` 的 `@remarks`（步骤 02 发现 `I-5`）与三条边界头注释**必须重写**。
- `coordination/export_graphs.ts`：`exportGraphs` 改 async（内部 `loadGraph` 已 async）。

### 1.4 公开签名两轨（`persistence/index.ts`）

| 异步轨（IndexedDB） | 同步轨（localStorage，不动） |
| --- | --- |
| `loadGraph` · `listGraphIds` · `listRootGraphIds` · `commitGraphs` · `exportGraphs` | `saveLastActiveRootId` · `loadLastActiveRootId` · `clearLastActiveRootId` · `saveNavCardPosition` · `loadNavCardPosition` |

### 1.5 穿透面与调用点

- `graph_store`：四入口 `loadGraphToView` / `commitBatchToGraphs` / `undo` / `redo` 改 async；私有 `buildGraphPath` / `findParentGraph` 与 `applyLogEntry` 连带改 async。
- `use-case` 公开签名改 async：`goToGraph` · `listRootGraphInfos` · `createRootGraph` · `renameRootGraph` · `deleteGraphTree` · `registerAllGraphs` · `ensureWorkspaceRoot` · `commitToCurrentGraph` · `commitBatches` · `undo` / `redo` · `exportGraphTree`。（`getGraphById` 只读内存注册表，保持同步。）
- 调用点改 async：各工具浮空窗 `onConfirm`、`NavigationPanel` 各 handler、`GraphNavigationCard.switchGraphTo`、`Graph.vue` 的 undo / redo keydown。
- `views/Graph.vue` 的 `onMounted` 启动链改 async 并**保序**：`registerAllGraphs → validateRegistryOnStartup → ensureWorkspaceRoot → loadGraphToView → renderer.mount → syncFromGraphData`（后两步依赖 `loadGraphToView` 完成）。
- `createRootGraph` 是**签名冲突点**：其幂等判断同步消费 `loadGraph(...).ok`，返回值被 `NavigationPanel` 同步消费 → 一并改 Promise。

### 1.6 测试与介质边界

- 直接返回值断言改 `await` / `resolves`（`graph_store.test.ts`、`graph/undo_redo.test.ts`、`tests/integration.test.ts` 等）；`mockReturnValue` 改 `mockResolvedValue`（`useNavigation.test.ts` / `useGraphOperation.test.ts` / `useLifecycle.test.ts`）。
- `persistence/storage_boundary.test.ts` 由「localStorage 边界」扩为「**介质边界**」：`localStorage` 仅允许出现在 `medium/local_storage.ts`，`indexedDB` 仅允许出现在 `medium/indexed_db.ts`。
- 介质级测试（`graph_data.test.ts` / `view_state.test.ts` / `coordination/export_graphs.test.ts`）与 `tests/integration.test.ts` 的持久化往返按新介质重写。

### 1.7 死代码清理

- 切换后 `local_storage.ts` 的 `listKeys` / `removeKey`（原唯一消费者是 `graph_data.ts`）失去消费者 → 按「不写兼容代码」删除；`resetMediumForTests` 保留（测试注入）。

### 影响范围（实现落点）

- **新增**：`frontend/src/persistence/medium/indexed_db.ts`
- **修改**：`persistence/index.ts` · `categories/graph_data.ts` · `coordination/commit_graphs.ts` · `coordination/export_graphs.ts` · `medium/local_storage.ts` · `graph/graph_store.ts` · `graph/use-case/{useNavigation,useLifecycle,useGraphOperation,export_graphs}.ts` · `views/Graph.vue` · `components/navigation-card/{NavigationPanel,GraphNavigationCard}.vue` · `feature-tools/**`（各工具 `onConfirm`） · `ui/operation_controller.ts` · `dev/**` · 上述测试
- **不动**：`categories/view_state.ts` · `frontend/src/composables/**`（`useDragPosition` 的同步 `storage.read` 契约因此保持） · 引擎包

### 决策项

**已确定决策**：

* **介质策略点 = 各类别各取所需介质**：`view_state.ts` → `local_storage`；`graph_data.ts`（及 P3 的 `operation_log.ts`）→ `indexed_db`。策略即类别的 import；`medium/` **不做**集中分派门面（避免 medium 认识类别标识 / 键前缀）。两条契约均保持成立。
* **图数据与操作日志必须同库**（与 `09` 同一答案）：IndexedDB 事务只覆盖单库，P3 的跨类别原子提交要求二者同事务 → 落**同一数据库**（不同 object store）。
* **异步化只穿透 IndexedDB 侧**：视图状态永远留 localStorage、天然同步 → 其 5 个公开函数**保持同步**，`useDragPosition` / `GraphNavigationCard` 零改动。
* **介质层事务入口命名** `writeBatchAtomically`：介质层能力（与 `writeString` 同前缀），避开引擎 `applyBatch(s)`。
* **旧 localStorage 图数据以空基线开始**：不写数据迁移代码；切换前由开发者用旧版本逐棵根图树导出信封（见 §3）。
* **边界断言扩展为介质边界**：两个介质各只有唯一合法宿主文件。
* **测试替身 = `fake-indexeddb` + `setupFiles`**：jsdom 不提供 IndexedDB → 新增 devDependency `fake-indexeddb`，新增 `frontend/tests/setup.ts` 注入全局 `indexedDB`，`vitest.config.ts` 增加 `setupFiles`。否则真原子性无直接证据路径。
* **旧 localStorage 残留**：**不动**，不写任何清空代码（属迁移代码，项目不写）；残留无害，需要时由开发者手工删除。

---

## 2. 收尾：导出信封导入（产品功能） ⏳

> 本节点是 `08` 主体后的**额外独立收尾**（不单独开步骤）：主体执行 → 简化 → 验证 → 用户检查 → 提交之后，再执行本节点并作为**第二次提交**。

### 目标

「导出」有对称的「导入」：把 `exportGraphs` 产出的信封文件（`{ format, graphs }`）读回并写入库，使开发者能把自己在介质切换前导出的数据恢复进 IndexedDB。**不写任何数据兼容 / 转换代码** —— 信封内即 `GraphData`，落库即完成。

### 2.1 `importGraphs`（persistence）

- 新增 `coordination/import_graphs.ts`：`importGraphs(envelope): Promise<ImportResult>`，校验 `format`，在**单事务**内按 id upsert 信封内全部图。
- 结果类型区分：格式不合法 / 介质失败 / 成功（与既有 `ReadResult` / `WriteResult` 判别联合风格一致）。

### 2.2 use-case `importGraphTree`

- 与 `export_graph_tree` 对称：读文件 → 校验格式 → `importGraphs` → **重跑 `registerAllGraphs`** → `validateRegistry` 校验（保证森林 / 树级不变量成立），失败**响亮报告**。

### 2.3 UI：激活导航面板导入入口

- `NavigationPanel.vue` 已有**占位导入按钮**（`disabled`，`title="导入 — 后续阶段"`）→ 激活并接入文件选择。
- 导入前**提示用户「同 id 数据将被覆盖」**（用户裁决：覆盖 + 重跑校验）。
- 交互与视觉对称于既有导出流程（`GraphExportDialog` 可参照）；视觉由 @designer 决定。

### 影响范围（实现落点）

- **新增**：`frontend/src/persistence/coordination/import_graphs.ts` · `frontend/src/graph/use-case/import_graphs.ts` · 导入相关 UI（新组件或扩 `GraphExportDialog`）
- **修改**：`persistence/index.ts` · `components/navigation-card/NavigationPanel.vue` · 测试

### 决策项

**已确定决策**：

* **导入 = 产品功能**（与导出对称，长期保留、有测试），非一次性工具。
* **冲突策略**：按 id upsert（覆盖同 id）；导入前**提示会覆盖**；导入后**重跑校验**。
* **本节点不简化**（代码量小、且需与导出保持对称），但**必须验证**。
* **导入后仅刷新导航列表**：重跑注册表 + 刷新导航面板，不强制切图；由开发者自行点选要看的根图。

---

## 3. 前置与交付顺序

**人工前置（开发者本人，须在介质切换合入前完成）**：

1. 在**旧版本**（介质仍是 localStorage）下，逐棵根图树经导航面板「导出」产出信封文件，保存到本地。
2. 切换后旧数据在 UI 上不可达 → 必须提前导出。

**交付顺序**：

1. `08` 主体：执行 → 简化（@cleaner）→ 验证（@oracle）→ 用户检查 → 提交。
2. `08` 收尾：向步骤 / 提示词文档追加本节点 → 用户确认 → 执行 → 验证 → 用户检查测试 → 提交（第二次）。

**定稿前置**：✅ 已满足（`07` 已于 2026-09-28 合并回本工作树）。

---

## 未决事项

- 目标态图自身需更新（`import_export.ts` → 实际 `export_graphs.ts`；并补导入）—— 属 `docs/临时文档/` 变更，需用户许可。
- `09` §6 要求 P3 收尾产出「持久化层**真实**子架构图」，届时需逐条核对 §1 的两列分叉与介质策略点。
- `09` §7 的 Q2 与本步 §1 决策项的「同库」是同一问题，已在两处同时定案。
