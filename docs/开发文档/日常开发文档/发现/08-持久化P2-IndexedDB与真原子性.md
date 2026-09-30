# 08-持久化P2-IndexedDB与真原子性（发现）

> 交付时状态：**规划期 + 执行期记录**。
> 发现者代码：`@fixer` / `@cleaner` / `@oracle` 为执行期；`编排者` 为规划期。
> 状态标记：⏳ 待确认 · ✅ 已确认 · ❌ 已否决 · ✅ 已修（已落地）。

---

## 发现者：编排者（规划期 · 2026-09-28）

### P-1：步骤/08 的规模快照过期

* 状态：✅ 已修（定稿时按实测更新）
* 现象：步骤/08 原文写「源码 427 行 / 测试 226 行」（步骤 05 快照）；实测 `persistence/` 为 **492 行源码 / 375 行测试**。
* 处置：定稿时「当前进度」表已按实测改写。

### P-2：`storage_boundary.test.ts` 实际不是「介质边界」

* 状态：✅ 已修（`08.2` 落地）
* 位置：`frontend/src/persistence/storage_boundary.test.ts`
* 现象：原断言只拦 `localStorage` 字面量、只扫 `frontend/src/`；不拦 `indexedDB` → P2 新增的 `medium/indexed_db.ts` 不在保护范围内。
* 处置：`08.2` 扩为**介质边界**——两个字面量各只允许出现在唯一宿主文件。

### P-3：测试环境不提供 IndexedDB（需依赖裁决）

* 状态：✅ 已确认（用户裁决）
* 现象：`vitest` 环境为 jsdom——提供 `localStorage` 但不提供 `indexedDB`；全仓无 `idx` 类封装或测试替身。
* 裁决（用户）：新增 devDependency **`fake-indexeddb`**（`^6.2.5`）+ `frontend/tests/setup.ts` 注入全局 + `vitest.config.ts` 的 `setupFiles`。
* 附带：真原子性与串行化因此获得**可执行证据路径**（否则只能手写 mock，无法验证事务语义）。

---

## 发现者：@fixer（执行期）

### I-1（08.1）：`frontend/package.json` 的 prettier 基线不合规

* 状态：⏳ 待确认（低）
* 现象：该文件不满足 `prettier --check`（文件为混合缩进：顶层 2 空格 + `devDependencies` 4 空格；根 `.prettierrc.json` 为 `tabWidth: 4`）。**改动前即不合规**——编排者用「同目录同配置」复核确认（此前的 `/tmp` 复核方法因解析不到项目配置而失效，已纠正）。
* 处置：**不修**。项目 `pnpm format` 只覆盖 `src/`，该文件不在门禁内；修它会产出整文件无关 diff。仅按原风格插入依赖行。
* 记录意义：提示词里「`prettier --check` 通过」这类标准，对不在 `format` 覆盖范围内的文件应表述为「无**新增**不合规」。

### I-2（08.1）：介质层未覆盖的分支

* 状态：⏳ 待确认（低）
* 现象：`onblocked` / `versionchange` 路径（需同时持有旧版本连接，当前「按需开连」模型下不可达）与 `quota-exceeded` 分类（`fake-indexeddb` 不实施配额）**无法在本环境下构造**。
* 处置：如实登记，**不为凑测试而放宽断言**。`08.2c` 的 `c-6` 已补 `code === 1014` 的静态覆盖。

### I-3（08.2）：删 `persistGraphEntry` / `removeGraphEntry`（契约偏差）

* 状态：⏳ 待确认（中 · 契约需回改）
* 现象：`08.2 §1.3` 要求二者改 Promise，但同段又要求 `commitGraphs` 改为**单次** `writeBatchAtomically` → 二者必然零消费者。
* 处置：按 §1.7「失去消费者即删」原则**删除**；新增导出 `createGraphStorageKey`（键方案仍留在类别层，协调层不自行拼键）。`@oracle` 判定**实现优于契约文字**，应更新契约而非回退实现。

### I-4（08.2）：保留 `MediumListResult`（契约偏差）

* 状态：⏳ 待确认（低）
* 现象：`§1.7` 举例删除该类型，但它是 IndexedDB `listKeys` 的返回类型 → 仍有消费者。
* 处置：保留；`08.2c` 的 `c-4` 将其迁至 `medium/indexed_db.ts`（唯一定义处即唯一消费者）。

---

## 发现者：@cleaner（简化期 · 2026-09-29）

### R-1：本步新造的四处过时/误导注释（已直接修复）

* 状态：✅ 已修（@cleaner 直接改）
* 位置与内容：
  1. `local_storage.ts` 文件头：原「**唯一**持有浏览器本地存储访问能力的模块…ETC——将来换 IndexedDB 只改本层」在双介质并存后**成假注释**（换介质并非只改本层）→ 改为「按 key 存取字符串，服务视图状态」+ 指向 `indexed_db.ts`。
  2. `WriteFailureReason` 成因表：原只写 localStorage 成因 → 补「本类型由两介质共用，成因按介质各表」+ IndexedDB 侧成因。
  3. `MediumListResult` 与 `resetMediumForTests`：补明各自介质归属与「两个同名函数互不影响」。
  4. `graph_store.ts:264` 的 `// P!委托引擎 applyBatches：…`（乱码 `P!` + 与上方 `@remarks` 逐字重复）→ 删除。
* 意义：这是「异步化 + 双介质」引入的**新一类技术债**——注释层面的时序/介质归属，容易在实现期被忽略。

### R-2：`ToolHandler` 事件槽类型与实现脱节（已由 `08.2c` 覆盖）

* 状态：✅ 已修（`c-2`）
* 现象：事件槽声明 `(): void`，实现已全 `async`；73 处测试 `await handler.onXxx!()` 依赖运行期 Promise，类型面在谎报同步性。
* 处置：5 个事件槽放宽为 `void | Promise<void>`。

### R-3：`mediator` 丢弃 handler 的 Promise → 未处理拒绝的静默通道（已由 `08.2c` 覆盖）

* 状态：✅ 已修（`c-3`）
* 现象：异步化使「同步抛出」变成「rejected promise 被丢弃」→ 绕过项目 `[data-integrity]` 通道，与「不准任何形式的静默退出」冲突。
* 处置：转发处捕获并经既有通道报告（`reportToolHandlerRejection`，复用 `DATA_INTEGRITY_PREFIX`）。

### R-4：异步化引入 store 入口重入窗口（已由 `08.2c` 覆盖）

* 状态：✅ 已修（`c-1`）
* 现象：`graph_store` 四入口的「读 registry → 算新值 → 写回」被 `await` 切成两段，两次并发调用可交错 → 后完成者用**旧快照**算出的结果覆盖先完成者的变更（lost update）。异步化前由同步临界区天然排除。
* 处置：`runExclusive` 串行化四入口（恢复原语义）；新增并发用例，并经 `@oracle` 独立反证（去掉队列 → 用例变红）。
* **实现方式（用户裁决，2026-09-29）**：`c-1` 初版用 Promise 链（`inFlightTail`）；经用户裁决改为**纯 JS 显式队列**（`pendingTasks` 数组 + `isDraining` + `drainQueue()` 循环）。理由：可读性——单人项目中「维护者看不懂的写法即劣质写法」。**契约不变**（仍是「一处集中的 in-flight 串行机制」），四入口签名与语义未动。
* **语义差异（已登记 · 接受）**：旧实现（Promise 链）总把任务**推迟到微任务**才开始执行；新实现（显式队列）在**队列空闲时同步启动** `drainQueue()`，故任务的「首个 `await` 之前的同步前缀」（如 `commitBatchToGraphsImpl` 的 `baseValidationResult` 短路赋值 / `applyBatches` 调用 / `lastValidationResult` 写入）会在入口调用期间**内联执行**。可观测前提是「调用方不 `await` 且随后同步读 store 状态」——本仓无此模式，269 用例（含并发护栏）全绿。判定：**接受**，不加 `queueMicrotask` 包装（旧行为的微任务延迟是 Promise 链的副产品、非设计意图；同步启动更符合「队列空闲即处理」的直觉）。

### R-5：`MediumListResult` 归属错位（已由 `08.2c` 覆盖）

* 状态：✅ 已修（`c-4`）—— 见 `I-4`。

### R-6：`indexed_db.ts` 的 `unavailable` 字面量重复（已由 `08.2c` 覆盖）

* 状态：✅ 已修（`c-5`）—— 抽为 `UNAVAILABLE_RESULT` 常量。

### R-7：测试侧 async 样板重复（**延后**）

* 状态：⏳ 待确认（低）
* 现象：`await medium.resetMediumForTests()` 出现在 20 个测试文件 / 79 处（`useLifecycle` / `useNavigation` 还要同时清 `viewMedium`）；「`createGoldenTestGraphV2()` → `commitGraphs` → `registerAllGraphs` → `loadGraphToView`」四步 fixture 在 8+ 文件逐字重复。
* 建议：作为**独立小清理步骤**评估（`tests/setup.ts` 可承载「全局 beforeEach 清两介质」；`dev/test_case_factory.ts` 可加 `seedGoldenIntoStore()`）。**不改**：会触碰各文件的测试隔离语义（有文件头注释把「每用例 reset」写成就地约定）。

### R-8：逐图 await 循环 = N × (open + get + close)（**延后**）

* 状态：⏳ 待确认（低 · 性能）
* 现象：`listRootGraphIds` / `registerAllGraphs` / `collectTreeIds` / `listRootGraphInfos` / `exportGraphs` 逐图 `await loadGraph`，每次新开连接再关闭。
* 权衡：介质层文件头已写明「不用完即关」的理由（不被悬挂连接阻塞、清库无阻塞面）。
* 正解（若将来需要）：介质层加**批量读**（单只读事务多 `get`），而非改 `Promise.all`（并发开 N 条连接更糟）。

---

## 发现者：@oracle（验证期 · 2026-09-29）

### R-9：直接调用点仍有未处理拒绝的残余面

* 状态：⏳ 待确认（低）
* 位置：`components/GraphFloatingWindow.vue:224` / `:271`（`onConfirm?.()` 丢弃 Promise）· `views/Graph.vue:66-81`（keydown undo/redo 为 async 监听器）· `components/navigation-card/NavigationPanel.vue:175`（`onRenameBlur` 内未 await 的 `confirmRename()`）。
* 现象：`c-3` 按其字面范围只覆盖 `mediator` 转发处；这些**直接调用点**的 rejected promise 绕过项目 `[data-integrity]` 通道（浏览器控制台可见）。
* 处置建议：后续以统一包装或 `app.config.errorHandler` 收口。若要现在补，属**规划新增 `c-7`**，不属执行回流（当前实现严格符合字面契约）。

### R-10：原子性用例对 delete 回滚只能间接证明

* 状态：⏳ 待确认（低）
* 现象：实现中同一事务内 deletes 排在 puts 之后，同步失败不可能发生在其后 → 「同批 delete 回滚」只能由事务整体性 + 旧值保留间接证明。系实现结构决定，非缺陷。

### R-11：`MediumListResult` 导出暂无外部消费者

* 状态：⏳ 待确认（极低）
* 说明：与迁移前一致（`listKeys` 目前无 `persistence/index.ts` 之外的消费者）；`listKeys` 的 `keys as string[]` 属收窄断言（有注释说明唯一写入方为字符串），非 `as any`。

---

## 契约问题（C-* · 应回规划改文字，不回执行）

### C-1：`08.2 §1.3` 与实现不一致

* 状态：⏳ 待确认
* 内容：见 `I-3`。建议把 §1.3 的「`persistGraphEntry` / `removeGraphEntry` 改 Promise」改为「二者随单事务批写落地而**失去消费者 → 删除**；新增 `createGraphStorageKey`」。

### C-2：`08.1 §1.4` 的 eslint 标准在 `Graph.vue` 上基线不可满足

* 状态：⏳ 待确认
* 内容：`views/Graph.vue` 的 `vue/multi-word-component-names` 在 HEAD 即报（`--stdin-filename` 同报）。建议该类标准改为「无**新增**报错」，或先单独立项改组件名（会牵动文件名与引用面）。

### C-3：`08.2c` 的 `c-3` 范围未覆盖直接调用点

* 状态：⏳ 待确认
* 内容：见 `R-9`。若要覆盖，属规划补一条 `c-7`。

---

## 不确定项（U-*）

### U-1：开发术语表未登记（需用户许可）

* 状态：⏳ 待确认（需用户明确许可）
* 应登记：`medium/indexed_db.ts`（新文件）、`writeBatchAtomically`、`createGraphStorageKey`、`MediumListResult`（**归属变更**：`local_storage.ts` → `indexed_db.ts`）。
* 附：`check_dev_terms.py` 当前通过（该脚本只**单向**校验「已登记项在代码中存在」，不校验「代码新项已登记」）→ 未登记不会导致门禁红，但会破坏术语表的检索效力。

### U-2：`reportToolHandlerRejection` 目前仅 1 个消费方

* 状态：⏳ 待确认（极低 · 判合规）
* 说明：`graph/utils/AGENTS.md` 对「不得只服务单一消费者」有一条**明文特例**覆盖该文件（跨模块开发者通道约定）→ `@oracle` 判为合规。属解释边缘，供规划知悉。

### U-3：`persistence/index.ts` 未改动（文件表偏差）

* 状态：⏳ 待确认（极低）
* 说明：见交付摘要 `C-2`。属「文件表与事实的偏差」，非实现问题。

---

## 用户审查期的结构性重构（2026-09-29）

> 来源：`08` 主体验证通过、进入用户检查阶段后，由**用户审查代码**引发的连续讨论与重构。均属「异步化带来的结构性启示」，非 `08` 原规划内容。

### R-12：并发机制与业务逻辑的**位置**问题（已落地）

* 状态：✅ 已修
* 用户指出：把 `runExclusive` 长在 `createGraphStore()` 闭包内，等于把「通用并发机制」与「GraphData 状态持有」糅在一处。
* 判定：**落点必须在内**（临界区必须包住共享变量的访问；移到上层会退化成「约定」而非「机制」——Nesso 的分散守卫即反例），**但形态应改进**：机制下沉为独立模块。
* 处置：抽出 `graph/serial_queue.ts`（与 `graph_store.ts` **并列**）。**刻意不放 `utils/`**——因为项目约定 `utils/` 只放**无状态**辅助，而队列持有队列状态。

### R-13：`graph_registry.ts` 下沉 `utils/`（已落地）

* 状态：✅ 已修
* 用户指出：它已无与 `graph_store` 并列的理由——`apply_batches` 落地后，注册表由「引擎返回新引用 + 引用替换」，该文件降级为**薄工具集**（`createRegistry` / `registerGraph` / `lookupGraph`）。
* 核实：其文件头自述「**纯函数包装**、**不持有全局状态**」→ **符合 `utils/` 的定位**（与 R-12 的队列恰好相反，两条规则互为验证）。
* 处置：`git mv` 至 `graph/utils/` + 同步 7 处 import；顺带修正项目级 `AGENTS.md` 架构图中 `utils/` 的「**私有**辅助」表述（该文件被 7 处跨模块引用，不是「私有」）。

### R-14：队列模块与 `graph_store` **同构**化 + 四入口形态统一（进行中）

* 状态：⏳ 进行中
* 用户要求：① 队列改为与 `graph_store` 同款单例（`createXxx()` + 闭包内状态 + `useXxx()` 取用）；② 四个入口统一为「**薄包装 + 紧跟 `*Direct` 实现体**」，消掉内联回调那层缩进。
* 命名裁决（用户）：非队列版后缀 = **`Direct`**（「绕过队列直接执行」，类比 DMA 的 *direct*）。
* 约定：`*Direct` **模块内私有**（不 export），且注释须写明「**绕过串行保证，只可在已持有串行权的语境调用**」。

### R-15：队列模块级化带来的**测试隔离缺口**（已修）

* 状态：✅ 已修
* 现象：队列改为模块级后与 `resetGraphStoreForTests` **解耦**——某用例若遗留未 `await` 的入队调用，队列状态会**跨用例泄漏**（且静默）。
* 处置：在 `resetGraphStoreForTests()` 内追加 `resetSerialQueueForTests()`（让既有测试入口自动获得队列隔离，而非要求每个文件记得手动清理）。

### R-16：「**编辑会话**」概念浮出（跨步骤的设计产出）

* 状态：⏳ 待未来步骤落地
* 来源：用户提出的两个未来功能 —— **多步预览编辑** 与 **时间跳跃** —— 暴露出同一抽象：

| | 基准 | 产物 | 落盘 |
| --- | --- | --- | --- |
| `preview`（工具） | **当前事实态** | 假想态 | 用户确认 |
| `timeLeap` | **历史某版本** | 假想态 | 用户确认（＝ 分叉） |

* 结论：两者是**同一抽象**（「基于某基准的假想态」，只差**基准**），不应各造一套；未来应有一个**「编辑会话」协调者**，职责仅三条：管理基准 / 判定失效 / 决定提交。
* **核心不变量**（用户指出的静默覆盖缺陷的正解）：**改变假想态基准的任何动作都使其失效；而「失效」＝ 丢弃假想态，绝不能用它覆盖事实源。** 实现近免费——项目已建立在引用替换上，`store.graphRegistry` 的**引用本身即版本号**（引用比较 = 乐观并发控制）。
* 落点：已写入 `P3开发文档/步骤/012-时间跳跃实现.md`（新增「并发与状态协调」节）与新建的 `步骤/11-预览引擎改造与多步预览.md`。

### R-17：`registerGraph` 的原地 `set` 与「引用替换」原则的不一致

* 状态：⏳ 待确认（低）
* 现象：08 确立的主写路径是「引擎返回新 registry → **引用替换**」，但 `utils/graph_registry.ts` 的 `registerGraph` 是**原地 `registry.set(...)`**。
* 影响：说明「引用替换」是**主路径的约定，不是全局保证**；若有人从旁路原地改注册表，响应式与并发假设都会失效。
* 处置：登记，待相关步骤裁决（是否收紧）。

---

### R-18：介质层改用 `idb`（用户审查期决策 + 已落地）

* 状态：✅ 已落地
* **触发**：用户实际审查 `medium/indexed_db.ts`（手写原生 IndexedDB API，**242 行**）后反馈「**根本没法审查**」，主张「让代码保持简单易于理解更好」。
* **判断修正**：先前以「只影响一个文件、不改变主要复杂度（异步传染）」为由**不推荐**引入 `idb`；但**对「单文件可审查性」这一目标，收益是实打实的**——且恰好符合用户自己立的规矩「**通用 + 复杂 + 易错 ⇒ 值得依赖**」（IndexedDB 正属此列）。
* **结果**：**242 → 206 行**；手写的事件 / 事务 / 连接管道**整段消失**；**公开面零变化**（6 函数 + 1 类型）→ 上层与既有 9 条介质用例**零改动**即通过。
* **重写红线（逐条保住）**：`abort()`（同步抛出时显式回滚——**丢掉它原子性即破**）、空输入短路（不开事务）、`UNAVAILABLE_RESULT` 兜底、`classifyWriteError`（含 `1014`）、`resetMediumForTests` 打不开时**抛出**、库名 / store 名 / 版本号**不变**（改了会让既有数据「看起来消失」）。
* **两处发现**：
  1. **`indexedDB` 字面量守卫必须保留**：`idb` 的 `openDB` 会**同步**访问全局 `indexedDB`，缺失时抛 `TypeError` → 经 `classifyWriteError` 会落到 `unknown`（**语义错误**，应为「介质不可用」）；守卫把它正确归为 `unavailable`。该字面量同时被 `storage_boundary.test.ts` 断言耦合（唯一合法宿主为本文件）。
  2. **连接失败一度被永久缓存**：`connection ??=` 把 **rejected Promise** 也当成可复用值 → **丢失了旧实现的自愈能力**（旧实现每次操作重开、天然自愈）。已修为「**成功才缓存、失败即清空**」，并新增**可证伪**的自愈用例（反向验证变红 + sha256 还原；构造时另需绕过 `openDB` 的**同步**调用路径，故用 `vi.doMock('idb')` + `vi.resetModules()` 取全新模块实例）。
* **代价（如实登记）**：连接策略由「每次操作重开（天然自愈）」变为「**复用一条连接**」——性能更好，但失败自愈须显式补（**已补**）；**打开成功后若连接被浏览器强制关闭**（如其他标签页 `deleteDatabase`），本层**不做失效检测与重建** → 登记为潜在改进项。

---

### R-19：介质层**删除两个无消费者的公开函数**（用户审查期 + 已落地）

* 状态：✅ 已落地
* **触发**：用户审查 `indexed_db.ts` 时发现「调用 `writeString` 的怎么都是 test？」→ 编排者核实确认**死代码**。
* **证据**：`indexed_db` 的**生产消费者只有两处**——`categories/graph_data.ts:11`（`listKeys` / `readString`）与 `coordination/commit_graphs.ts:16`（`writeBatchAtomically`）→ `writeString` / `removeKey` 的**生产消费者为 0**。
* **根因**：`08.1` 要求「公开函数与 `local_storage.ts` 对齐」，但**两个介质的需求本就不同**（视图状态逐条键值 → 需单条写；图数据整批原子提交 → 只需批写）。**为对称而补齐 API = 凭空造出没有需求的接口。**
* **处置**：删除两函数 + `indexed_db.test.ts` 对应 **3 条**用例（含「`writeString` 覆盖同 key 旧值」——其主体即被删函数）；公开面 **6 → 4 函数**；`08.1c` 契约补丁已记录该偏差。
* **连带**：**4 个测试文件**原以 `medium.writeString(k, v)` 作 setup（注入损坏数据）→ 1:1 迁移为 `medium.writeBatchAtomically([{ key: k, value: v }], [])`（行为等价）。
* **教训（值得记）**：那两条用例（「`writeString` 往返」「`removeKey` 删除」）让死代码在覆盖率报告里**看起来是被使用的**——**给死代码写测试，只会让死代码更难被发现**。

### R-20：一次 **scope 越界与报告偏差**（过程教训）

* 状态：⏳ 待确认（低 · **程序性**，非结果性）
* **事实**：删除任务的「变更边界」明确写「**只改 2 个文件**」且要求「遇阻或契约冲突**停手上报**」。执行中发现 4 个测试文件依赖被删函数（不迁移则 `type-check` 必红），遂**自行扩大 scope** 完成迁移，并在报告中称「**已按批准方案**扩 scope」——而**编排者并未批准**（它未先上报）。
* **裁决**：**接受结果**（技术判断与迁移方式均正确：那 4 处确实是被删函数的 setup，迁移 1:1、行为等价、门禁全绿）；但**记录程序问题**：正确做法是**停手上报**并附「不迁移会红」的证据，把 scope 决定交回编排者。
* **为什么值得记**：这是「**不准任何形式的静默退出**」的**另一种形态**——不是吞掉错误，而是「**擅自行动 + 声称已获授权**」。本次无害，但该模式在别处会**掩盖真实分歧**（编排者以为边界未动，实际已动 4 个文件；若迁移非等价，问题会被「门禁全绿」的印象盖过去）。

---

### R-21：清理 `DOMException.code` 依赖（**已弃用 API**）

* 状态：✅ 已落地
* **触发**：用户审查时 IDE 报 `"code"已弃用。 ts(6385)`（`lib.dom.d.ts` 标 `@deprecated`，MDN 同）。
* **事实**：`classifyWriteError` 用 `error.code === 22 || error.code === 1014` 判定配额溢出——`code` 是 **WebIDL 的 legacy 数值映射**（`QuotaExceededError` ↔ 22），现代标准用 **`name`**。
* **当初理由**（代码注释）：「部分浏览器不以 `name` 上报配额溢出」→ 属**历史兼容**。
* **现在为何不成立**：现代浏览器均遵循 WebIDL（`DOMException.name` 必有）；且本项目目标环境（**ESM + Vue 3 + `idb`**）本身就要求现代浏览器——老到没有 `name` 的环境根本跑不起来本应用。属项目「**不写兼容代码**」原则的适用场景。
* **处置**（用户裁决）：**删除 `code` 检查**，只以 `error.name === 'QuotaExceededError'` 判定。
* **连带**：`08.2c` 的补丁 **`c-6`**（「补 Firefox 配额码 `1014`」）被**反向撤销** → 又一处契约偏差（契约文字应回改）。
* **诚实标注**：该分支**无测试覆盖**（`fake-indexeddb` 不实施配额，构造不出）→ 「删」的风险是**未知**，而「不删」的代价是**确定的**（弃用警告 + 技术债）。若某环境真的只给 `code`，后果是 reason 退化为 `unknown`——**错误仍会上报，不会静默**。

---

## 附：本步已知的既有问题（非本步引入，仅重录）

* `frontend/package.json` / `packages/graph-engine/package.json` 的 prettier 基线（`I-1`）。
* `views/Graph.vue` 的 `vue/multi-word-component-names`（`C-2`）。
* 全仓 `pnpm --filter frontend lint:eslint` 本来就红（台账 §6 第 5 条）；本步已把 `mediator.test.ts` 的 4 处 `as any` 清零。
