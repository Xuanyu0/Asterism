# 08-持久化P2-IndexedDB与真原子性 ⏳

> **状态：已定稿**（2026-09-29）—— 规划决策已定（见 §1 / §2 的「决策项」）；**定稿硬前置已满足**：`07` 已于 2026-09-28 交付并合并回本工作树（`16d009f` / `9a7e2c0` / `318da02` / `1186d97`），其 `graph_store` 的 `skipValidate` 透传**已删除**（全仓零命中），本步不再与 `07` 争该文件。
> **主体已交付**（2026-09-29，`8b04480` 实现 / `13a8d6e` 文档）。
> **§2（收尾）已改版**（2026-10-01）—— 触发原因：规划期用**真实信封文件**对既有原语做干跑，暴露一处规划缺口（`F-2`）。改版结论见 §2.5「决策项」。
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

## 交付摘要

> **状态**：`08` **全部交付并已提交** —— 主体（`08.1` + `08.2` + `08.2c`）`8b04480`；收尾（`08.3` 信封导入）`00cf815`。文档提交 `13a8d6e` / `1a29d03`，另有约定提交 `38665fc`（Vue 组件 script 组织约定）与视觉提交 `ab25d02`（两个 IO 弹窗）。

**实现范围**：主体 46 个已跟踪文件修改 + 4 个新增（`medium/indexed_db.ts`、`medium/indexed_db.test.ts`、`tests/setup.ts`，及 `fake-indexeddb` 依赖登记）。收尾 4 个新文件（`graph/use-case/import_graphs.ts` 与其测试、`components/navigation-card/GraphImportDialog.vue`、`tests/import_round_trip.test.ts`），另将 `coordination/export_graphs.ts` 与其测试改名为 `import_export_graphs.ts`。

**契约**：[`提示词/08-持久化P2-IndexedDB与真原子性/`](../提示词/08-持久化P2-IndexedDB与真原子性/)（`08.1` / `08.2`，后者末尾含 `08.2c` 补丁节；`08.3` 为收尾，经 v2 / v3 两次改版）。

**执行链**：主体 `08.1`（@fixer）→ `08.2`（@fixer）→ 简化（@cleaner）→ `08.2c` 补丁（@fixer）→ 验证（@oracle，**通过 · 无回流项**）。收尾：契约 v2（校验前置）→ 执行 → 简化 → 验证（@oracle **不通过**，回流 `R1` / `R2`）→ 契约 v3 → 执行 → 简化 → 验证（通过）→ 用户复核发现 `E-24` → 修复 + 聚焦重验（通过）→ `E-19` / `E-20` 收口（含变异反向验证）→ 真实文件端到端 3/3。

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

## 2. 收尾：信封导入（产品功能） ⏳

> 本节点是 `08` 主体后的**额外独立收尾**（不单独开步骤）：主体已提交（`8b04480` / `13a8d6e`），本节点作为**第二次提交**。

### 目标

「导出」有对称的「导入」：把 `exportGraphs` 产出的信封文件（`{ format, graphs }`）读回并写入库，使开发者能把自己在介质切换前导出的数据恢复进 IndexedDB。**不写任何数据兼容 / 转换代码** —— 信封内即 `GraphData`，落库即完成。

**验收锚点（开发者指定）**：必须能导入开发者**真实导出**的信封文件（本地导出 → 导入 → 画布可见）。

### 2.0 规划期实测（2026-10-01）

用**真实信封文件** + **既有原语**（`commitGraphs` → `listGraphIds` / `loadGraph` → 注册 → `validateRegistry`）做干跑，未写任何新代码：

| 文件 | `format` | 内容 | `validateRegistry` |
| --- | --- | --- | --- |
| `asterism-模型.json` | 1 | 1 根图（12 节点 / 10 边） | ✅ 通过 |
| `asterism-模型 (1).json` | 1 | 1 根图，**同 id** `8553aba6…` | ✅ 通过 |
| `asterism-金牌测试图.json` | 1 | 根 `graph-golden` + 子图 `sub-golden` | ❌ `TREE_REFERENCE_UNRESOLVABLE`（`node-g5` → `graph-silver` 不在信封内） |

两条结论：

* `F-1`：第三个文件是**旧版本产出的自相矛盾快照**（当前 `dev/test_case_factory.ts:144` 明确「银牌图挂在金图树内」，而该文件只含金图 + `sub-golden`），**不是导入缺陷**。
* `F-2`：原 2026-09-29 版 §2.2 只写「失败响亮报告」，**未规定校验不通过后系统处于什么状态**。按 `validateRegistryOnStartup` 语义，校验不通过 ⇒ `baseValidationResult` 置位 ⇒ `graph_store.ts:305` 守卫**阻断一切写入（含 undo/redo），不降级运行**——即「导入一个内容悬空的信封 = 应用变只读」。该缺口由 §2.5 的「校验前置」决策关闭。

### 2.1 信封契约双向化（persistence）

- `coordination/export_graphs.ts` **改名为** `import_export_graphs.ts`（**只改本层**；`graph/use-case/` 与 UI 层保持「导出 / 导入」两文件形态，与两个 UI 组件的形态一致）。同目录测试文件同步改名。
- 新增 `isSupportedExportEnvelope(value: unknown): value is GraphExportEnvelope`：信封 `format` 判据，与版本常量 `GraphExportFormatVersion` 同处（契约的唯一持有者）。
- 新增 `importGraphs(envelope: GraphExportEnvelope): Promise<WriteResult>`：按 id upsert 信封内全部图，**单事务**；实现**委托 `commitGraphs({ upserts: envelope.graphs, deletes: [] })`**——不直连介质层、不重复键方案。
- **不新增结果类型**：介质失败复用既有 `WriteResult`（`WriteFailureReason`）；格式不合法由 `isSupportedExportEnvelope` 在调用侧判定。
- `persistence/index.ts` 增导出 `importGraphs` / `isSupportedExportEnvelope`。

### 2.2 use-case：预检 + 导入

- `graph/use-case/import_graphs.ts`（v2 已新增），与 `export_graphs.ts` 同骨架。**v3 公开面**：`useGraphImport()` → `{ inspectImportFile(file): Promise<ImportInspection>; importGraphTree(file): Promise<ImportResult> }`。文件 I/O 留在本层，对称于 `downloadJsonFile`。
- **共享私有核心**（两个公开函数都走它，顺序即契约）：

  1. 读文件文本（失败 → `unreadable-file`）
  2. `JSON.parse`（失败 → `malformed-json`）
  3. `isSupportedExportEnvelope`（不符 → `invalid-envelope`，**不写库**）
  4. **结构守卫**（`R1`）：每个载荷元素必须是「非 `null` 对象 + `id` 为非空字符串」，且 **`id` 不得重复**；不满足 → `invalid-envelope`。理由：这是 `GraphRegistry` 键类型的**前置条件**（越过即污染键空间 `graph:undefined` / `graph:42`），**不是**图语义校验（那归 `validateRegistry`）。**重复 id** 另有一条专门理由（2026-10-02 裁决）：重复 id 的信封**自相矛盾**（写入是 last-wins，而值等价比较拿先到者比 → 会误报成 `storage-failed`，把排查引向存储层），故在守卫处显式拒绝。
  5. **候选校验**：以内存注册表（启动已全量注册、导入只 upsert 不删除 ⟹ 内存 ⊇ 磁盘）叠加信封内图构造候选 → `validateRegistry`；不通过 → `invalid-registry`，**拒绝导入、库不变、应用仍可写**。
     - **副作用归属（2026-10-02 用户验收期裁决，`E-24`）**：共享核心**不得**写校验通道；「写 `lastValidationResult` + `reportRegistryInvalid`」**只在 `importGraphTree` 的失败路径**执行（含队列内重跑失败）。理由：预检在**选文件**那一刻运行，若它写校验通道，错误面板会落在弹窗遮罩（`z-index` 1000 > 通知面板 998）的灰底上、不显眼；用户裁决「校验信息只在**确认导入**那一刻显示」。
  6. **try/catch 兜底**（`R1`）：包住第 4–5 步，残余抛出 → `invalid-envelope`，兑现「不抛异常」承诺

- **写入段**（`R2`）：第 5 步通过后，把「候选校验 → 写库 → 重注册 → 复核 → 后置条件自检」整段放进 `useSerialQueue().runExclusive(...)`，与 store 四入口共享同一串行队列 → 关闭「并发写交错丢图」与「并发删除致复核失败、应用变只读」。`inspectImportFile` **完全无副作用**（不写持久化 / 图数据 / store 状态，亦不报告）、**不入队**；预检与真正导入之间的 TOCTOU 由队列内重跑的候选校验兜住。
- **三条后置条件**（任一不成立即返回失败，**不得报成功**）：

  | # | 后置条件 | 不成立 |
  | --- | --- | --- |
  | 1 | `importGraphs` 返回 `{ ok: true }` | 写 `storageError` → `storage-failed` |
  | 2 | 重注册后信封内每个 id **均以信封内的值**存在于 `store.graphRegistry`（值等价比较） | `storage-failed` |
  | 3 | `validateRegistryOnStartup()` 后 `baseValidationResult === null` | `storage-failed` |

- `inspectImportFile` 另做**冲突检测**：信封内 id 与内存注册表已存在 id 的交集 → 每个 id 映射为**所属根图标题**（私有辅助，不上提 `graph/utils/`），去重后返回 `conflictingRootTitles`。
- 结果类型：`ImportFailureReason`（具名联合，两个结果类型共用）· `ImportResult = { ok: true } | { ok: false; reason: ImportFailureReason }` · `ImportInspection = { ok: true; value: { conflictingRootTitles: string[] } } | { ok: false; reason: ImportFailureReason }`。介质失败细因经既有 `storageError` 通道呈现，不塞进联合。
- **不强制切图**；刷新导航列表由 UI 负责。

### 2.3 UI：导入入口与**条件化**覆盖提示

> `GraphImportDialog.vue`（受控弹窗）与导航面板的导入入口已就位；本节点改**覆盖提示的条件化**与预检接线（`E-24`：校验信息只在**确认导入**那一刻上报）。

- **`GraphImportDialog.vue`**：props `{ visible; overwriteWarning: string | null }`，emits `{ selectFile; importFile; close }`；选文件后立即 `selectFile`；覆盖警告块**仅在 `overwriteWarning !== null` 时渲染**。
- **删除 v2 的无条件警告**（「同 id 的图会被覆盖」整块）—— `id` 字段对用户不可见，**不得出现在用户文案里**。
- **`NavigationPanel.vue`**：新增 `importOverwriteWarning`；`handleImportSelectFile` 调 `inspectImportFile` →
  - 无冲突 → 警告 `null`（**不显示任何警告**）
  - 恰 1 个受影响根图 → 「此操作会覆盖当前已有图谱「X」」
  - >1 个 → 「此操作会覆盖当前已有图谱「X」等 N 棵」（**不得静默丢弃**其余冲突）
  - 预检失败 → 警告 `null`，**不做任何上报**（`E-24` 裁决 ①：校验信息只在**确认导入**那一刻显示）；失败上报全部留给 `handleImportFile`（确认时弹窗已先关 → 底部错误面板可见，不被遮罩盖住）
- 失败反馈走既有存储错误通道（`Graph.vue` 按 `graphStore.storageError` 渲染）与 `lastValidationResult`，与 `handleExportRootGraph` 同法；不新开提示机制。
- 交互与视觉由 @designer 决定；视觉骨架与导出弹窗对称。

### 2.4 测试

- `importGraphs`：格式合法 / 非法、upsert 覆盖、单事务失败回滚。
- `importGraphTree`：读文件失败、`JSON.parse` 失败、`invalid-envelope`、**`invalid-registry` 拒绝导入且库不变**、成功后重注册与复核。
- **`R1` 结构守卫**：`[null]` / `[42]` / `[{}]` / `[{id:''}]` / `[{id:42}]` / `nodes:null` 等畸形载荷 → 一律 `invalid-envelope`、**不抛异常**、介质与注册表均无变化（断言不出现 `graph:undefined` / `graph:42` 键）。
- **`R2` 后置条件**：重注册后置条件不成立 → 返回 `storage-failed`（**不得** `ok:true`）；复核失败 → 返回失败且如实登记 `baseValidationResult` 状态。
- **`R2` 串行化**：导入飞行期间发起 store 写入 → 断言不交错、内存与磁盘一致。
- **`inspectImportFile`**：无冲突 `[]`；根图 id 冲突 → 该根图标题；**子图 id 冲突 → 其所属根图标题**；多个不同根图冲突 → 去重不丢；文件层面失败 → 与 `importGraphTree` 同一 reason。
- **集成往返**：golden fixture 导出 → 导入 → 注册 → `validateRegistry` 通过；悬空引用信封 → 被拒且库不变。
- 遵守测试约定（`test()`；`.test.ts` 禁 `import ... from 'vitest'`）。

### 影响范围（实现落点）

- **改名（v2）**：`persistence/coordination/export_graphs.ts` → `import_export_graphs.ts`（+ 其测试文件）；同步 `persistence/index.ts` 与 import 方
- **新增（v2）**：`graph/use-case/import_graphs.ts` · `components/navigation-card/GraphImportDialog.vue` · 上述测试
- **修改（v2）**：`persistence/index.ts` · `components/navigation-card/NavigationPanel.vue` · `graph/use-case/useLifecycle.ts`（仅扩写 `validateRegistryOnStartup` 的 `@remarks`：启动与导入后均为「重算基线」）
- **修改（v3）**：`graph/use-case/import_graphs.ts`（结构守卫 / 串行化 / 后置条件 / 预检）· `components/navigation-card/{GraphImportDialog,NavigationPanel}.vue`（覆盖提示条件化）· `tests/import_round_trip.test.ts`（过期注释）· `docs/开发文档/开发术语表.md`
- **不动**：`persistence/**`（v3 不再动）· `graph/serial_queue.ts`（**只复用**）· `categories/**` · `medium/**` · `coordination/commit_graphs.ts` · 引擎包

### 2.5 决策项

**已确定决策**：

* **导入 = 产品功能**（与导出对称，长期保留、有测试），非一次性工具。
* **冲突策略**：按 id upsert（覆盖同 id）。
* **覆盖提示条件化**（2026-10-02，用户口径）：`id` 字段对用户不可见 → **不得**无条件提示「同 id 会被覆盖」；只在导入确会覆盖**已有**图谱时，提示**相应根图的标题**（恰 1 个给标题；>1 个给首个 + 数量，不静默丢弃）。为此新增只读预检 `inspectImportFile`。
* **校验前置**（2026-10-01 改版）：**导入前候选校验，不通过即拒绝**——库不变、应用仍可写。取代原「先写库再重跑校验，失败即进只读守卫」。
* **元素形状兜底**（2026-10-02，回流 `R1`）：结构守卫（非 `null` 对象 + `id` 为非空字符串）+ try/catch 兜底，均归 `invalid-envelope`，**零新 reason**。判据 `isSupportedExportEnvelope` **不**加深元素校验。
* **写入段原子化 + 失败显式化**（2026-10-02，回流 `R2`）：把「候选校验 → 写库 → 重注册 → 复核 → 后置条件自检」纳入 `useSerialQueue().runExclusive`（复用 store 同一队列）；三条后置条件任一不成立即返回 `storage-failed`，**不得报成功**。**不改** `registerAllGraphs` / `validateRegistryOnStartup` 签名。
* **后置条件 2 收紧为值等价比较**（2026-10-02 验证期，`E-13`）：`E-13a`（单键回读失败 + 预存 id）与 `E-13b`（枚举失败 + 覆盖写）会漏过「只验存在性」→ 内存旧值 / 磁盘新值静默分叉。改为「信封内每个 id **均以信封内的值**存在」。
* **重复 id 显式拒绝**（2026-10-02 验证期，`E-19`）：结构守卫拒绝重复 id → `invalid-envelope`。成因是**载荷歧义**（不是存储故障），归 `storage-failed` 会把排查引向错误方向；真实导出路径产不出重复 id，此判据只对手工 / 篡改文件生效。
* **队列内异常不穿透 + 不静默**（2026-10-02 验证期，`E-20`）：队列任务体整体 try/catch → `storage-failed`；**catch 内补开发者通道报告**（复用 `DATA_INTEGRITY_PREFIX`），不得完全静默丢弃异常对象。用户可见文案不变。
* **校验信息只在确认时显示**（2026-10-02 用户验收期，`E-24`）：预检在**选文件**时运行（仅为计算覆盖警告），但**不得**产生任何用户可见信号（不写校验 / 存储通道、不报告）；失败上报**全部后移到 `importGraphTree`**（确认时弹窗已先关 → 底部错误面板可见）。为此 `inspectImportFile` 必须是**完全无副作用**的只读预检。**注意**：仅改组件不够 —— 副作用原本在 use-case 的共享核心里（写 `lastValidationResult` + `reportRegistryInvalid`），必须一并后移。
* **写路径复用**：`importGraphs` 委托既有 `commitGraphs`；不直连 `writeBatchAtomically`。
* **信封契约同文件**：导出 / 导入同落 `import_export_graphs.ts`（只改 persistence 一层）。
* **不新增 persistence 结果类型**：persistence 侧复用 `WriteResult`；用例侧 `ImportResult` / `ImportInspection` 与 `ExportResult` 同角色，共用具名联合 `ImportFailureReason`。
* **UI = 新建 `GraphImportDialog.vue`**：与 `GraphExportDialog.vue` 对称。
* **导入后仅刷新导航列表**：重注册 + 刷新导航面板，不强制切图；由开发者自行点选要看的根图。
* **本节点不简化**（代码量小、且需与导出保持对称），但**必须验证**。
* **术语表须先获许可**再登记（本轮许可已取得）。
* **回流改动并入 `08.3` 同一次提交**（2026-10-02）：`08.3` 尚未提交，不留下「已知不通过」的历史节点。

---

## 3. 前置与交付顺序

**人工前置（开发者本人）**：

1. ✅ **已完成**：在**旧版本**（介质仍是 localStorage）下逐棵根图树经导航面板「导出」产出信封文件。2026-10-01 规划期实测得 3 个信封（`asterism-模型.json`、`asterism-模型 (1).json`、`asterism-金牌测试图.json`），质量见 §2.0。
2. 切换后旧数据在 UI 上不可达 → 必须提前导出（已满足）。

**交付顺序**：

1. `08` 主体：✅ 已交付并提交（`8b04480` / `13a8d6e`）。
2. `08` 收尾：✅ 已交付并提交（`00cf815` / `1a29d03`）。链路：契约 v2（校验前置）→ 执行 → 验证（@oracle **不通过**，回流 `R1` / `R2`）→ 契约 v3 → 执行 → 验证（通过）→ 修复 `E-24` 并聚焦重验（通过）→ **真实文件端到端 3/3**（`asterism-模型 (1).json` → 12 节点 / 10 边；同 id 二次导入验覆盖；金牌图被拒且库不变、应用仍可写）。

**定稿前置**：✅ 已满足（`07` 已于 2026-09-28 合并回本工作树）。

---

## 未决事项

- 目标态图自身需更新（`import_export.ts` → 实际 `import_export_graphs.ts`；并补导入）—— 属 `docs/临时文档/` 变更，需用户许可。
- `09` §6 要求 P3 收尾产出「持久化层**真实**子架构图」，届时需逐条核对 §1 的两列分叉与介质策略点。
- `09` §7 的 Q2 与本步 §1 决策项的「同库」是同一问题，已在两处同时定案。
- ✅ `步骤/09-持久化P3-操作日志持久化.md:78` 的过期路径引用已同步（并补记「导出 / 导入同文件双向、导入已由 `08` §2 收尾落地」，随 `1a29d03`）。
- `asterism-金牌测试图.json` 是**旧快照**（自相矛盾，见 §2.0），导入必被拒 → 若需保留该数据，应在**当前版本**重新导出；该文件同时是「拒绝导入」路径的真实样本。
- **P3 与信封的关系（前瞻）**：本步信封只含图数据；P3 加入操作日志后，「导入是否需含日志」「格式版本是否升位」需在 `09` 规划期裁决。
