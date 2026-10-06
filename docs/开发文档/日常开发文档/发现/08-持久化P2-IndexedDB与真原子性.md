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

## 发现者：编排者（收尾规划期 · 2026-10-01）

### F-1：真实信封干跑暴露「旧快照自相矛盾」样本

* 状态：⏳ 待确认（低 · 属数据处理，非代码问题）
* 现象：开发者真实导出的 3 个信封中，`asterism-金牌测试图.json` 含 `graph-golden`（其 `node-g5` 引用 `graph-silver`）与 `sub-golden`，但**不含 `graph-silver`** → `validateRegistry` 报 `TREE_REFERENCE_UNRESOLVABLE`。
* 根因：该文件（2026-09-23 导出）产出时树收集不完整，或银图当时尚未挂入金树；`dev/test_case_factory.ts:144` 现已明确「银牌图挂在金图树内的子图」。**非导入缺陷**。
* 处置：**保留该文件为「拒绝导入」路径的真实样本**（见 `U-4`）；若需保留其数据，应在当前版本重新导出。

### F-2：`§2.2` 未规定「校验不通过后系统处于什么状态」（规划缺口 · 已裁决关闭）

* 状态：✅ 已修（步骤/08 §2 已改版）
* 现象：原 `§2.2` 只写「导入后重跑校验，失败响亮报告」；按 `validateRegistryOnStartup` 语义，校验不通过 ⇒ `baseValidationResult` 置位 ⇒ `graph_store.ts:305` 守卫**阻断一切写入（含 undo/redo），不降级运行**。即「导入一个内容悬空的信封 = 应用变只读」，而原文无摆脱路径。
* 裁决（用户，2026-10-01）：**校验前移到写库之前** —— 以内存注册表（启动已全量注册、导入只 upsert ⟹ 内存 ⊇ 磁盘）叠加信封构造候选注册表跑 `validateRegistry`；不通过即拒绝导入、**库不变、应用仍可写**。
* 意义：缺口**不在代码**，而在「失败态的规划空洞」。判据：凡写「失败即响亮报告」的设计，必须同时规定**失败后的系统状态**。

### C-4：提示词 `08.3` 落后于 `08.2` 落地后的现实（已回改）

* 状态：✅ 已修
* 内容：
  1. 原 `§2.1` 让执行者用介质层 `writeBatchAtomically` + `serializeGraphs` 自拼事务 → 与 `commit_graphs.ts` 已有的单事务 upsert 能力**重复实现**。改为**委托 `commitGraphs`**。
  2. 原「当前状态」称「介质层 `writeBatchAtomically`」，未反映介质层已改 `idb`、公开面 6→4（`R-19`）、`code === 1014` 已撤（`R-21`）。
  3. 原「由执行者报告 `ImportResult` 最终命名」与项目「禁止自行造词」术语纪律冲突 → 名称已在提示词中定死。
  4. 原「导入后重跑校验」未规定失败态 → 见 `F-2`。
* 另含用户裁决的两处结构变更：信封契约**双向同文件**（`export_graphs.ts` → `import_export_graphs.ts`，**只改 persistence 一层**）；UI **新建 `GraphImportDialog.vue`**（不扩 `GraphExportDialog.vue`）。

### C-5：`步骤/09:78` 的路径引用将随改名过期

* 状态：✅ 已修（2026-10-02，经用户许可同步）
* 现象：`步骤/09-持久化P3-操作日志持久化.md:78` 写「`coordination/`：目标态写 `import_export.ts`，实现是 `export_graphs.ts`」；本步改名后该行过期。
* 处置：已改为 `import_export_graphs.ts`，并补记「导出 / 导入同文件双向、导入已由 `08` §2 收尾落地」。

### U-4：`asterism-金牌测试图.json` 的处置（需开发者裁决）

* 状态：⏳ 待确认
* 选项：① 放弃该数据；② 在**当前版本**重新导出（银图已挂入金树，届时信封应合法且可导入）；③ 保留旧文件作「拒绝导入」路径的验收样本（不影响 ②）。
* 说明：不影响 `08.3` 的交付与验收（验收锚点为 `asterism-模型 (1).json`）。

### 规划期实测（真实信封 × 既有原语）

| 文件 | `format` | 内容 | `validateRegistry` |
| --- | --- | --- | --- |
| `asterism-模型.json` | 1 | 1 根图（12 节点 / 10 边） | ✅ |
| `asterism-模型 (1).json` | 1 | 1 根图，同 id `8553aba6…` | ✅ |
| `asterism-金牌测试图.json` | 1 | 根 `graph-golden` + `sub-golden` | ❌ `TREE_REFERENCE_UNRESOLVABLE` |

* 方法：`commitGraphs({ upserts: envelope.graphs, deletes: [] })` → `listGraphIds` / `loadGraph` → 注册 → `validateRegistry`。**零新增代码**跑通 → 印证「导入的写路径无需新造」。
* 证据性质：一次性干跑，脚本未入库（依赖本机绝对路径 `/mnt/c/Users/xuanyu/Downloads`），故不可作为可提交的回归证据；可提交的等价证据见 `08.3` 的「集成往返」用例。

---

## 发现者：编排者 / 执行期 subagent（2026-10-01）

### E-1：jsdom 26 未实现 `Blob.text()`（执行期实测 · 记录已按最终实现订正）

* 状态：✅ 已修（最终实现：测试侧 polyfill，非用例层回退）
* 现象：`File.prototype.text` 在 jsdom 26 下为 `undefined`。契约 §「不确定事项」已预告该风险，其预案是「用例层退回 `FileReader`」。
* 最终实现（偏离预案，见 `E-7`）：`@fixer` 首版按预案在用例层写了 `readFileText` 回退；简化阶段（编排者批准）改为 **`frontend/tests/setup.ts` 补 `Blob.prototype.text` polyfill（仅缺失时安装）**，生产代码退化为单一 `await file.text()`，`readFileText` 已删除。
* 评价：polyfill 属**实现优于预案** —— 生产代码不再携带永远走不到的分支，且该做法与 `tests/setup.ts` 既有职责（为 jsdom 注入缺失 API，如 `fake-indexeddb`）一致。@oracle 探针 `E` 核实：仅在缺失时安装、FileReader 路径读取正确、全仓仅此一处使用，未见掩盖缺陷或与其他测试交互。

### E-2：`GraphExportFormatVersion` 是类型别名，运行时无值 → 版本号出现两处字面量（记录已按最终实现订正）

* 状态：✅ 已修（最终实现：模块私有运行时常量）
* 现象：`export type GraphExportFormatVersion = 1` 只在类型层存在；`isSupportedExportEnvelope` 的运行时判据只能写 `=== 1`，而 `exportGraphs` 返回值同样写 `{ format: 1 }` → **同一概念两处运行时字面量**，升版本漏改一处即静默不兼容。
* 最终实现（偏离本条初稿的「本轮不动」，见 `E-7`）：`@fixer` 首版写 `=== 1` + 内联注释；简化阶段（编排者批准）新增**模块私有**（**不 export**）常量：
  `const GRAPH_EXPORT_FORMAT_VERSION: GraphExportFormatVersion = 1`，两处字面量均改引用它。
* 关键性质：常量带类型标注 `: GraphExportFormatVersion` → **类型别名一旦升位，该常量立即编译报错**，形成编译器强制的单一事实源；因未 export，不新增公开标识符，无需术语表登记。
* 评价：优于本条初稿的建议方案（初稿设想的 `type = typeof CONST` 会改动既有公开类型定义形式）。

### E-3：失败文案表分散于三处

* 状态：⏳ 待确认（低 · 可读性）
* 现象：`graph/use-case/import_graphs.ts:175` 的 `STORAGE_FAILURE_MESSAGES`（介质成因 3 条）、`NavigationPanel.vue` 的 `IMPORT_FAILURE_MESSAGES`（文件层面 3 条）与既有 `EXPORT_FAILURE_MESSAGES`（2 条）各自成表。
* 依据（@designer 的边界决策，已复核认可）：用例层持有真实细节（`WriteFailureReason` / 引擎 `ValidationResult`），UI 不得覆盖，否则 `invalid-registry` 会被「存储错误优先」的展示规则盖掉真实校验问题、`storage-failed` 会丢失「空间不足」这类可行动信息。故两表**分属不同层、语义不同**，不是重复。
* 待评估：是否值得收口到一处（注意不得违反 `frontend/src/components/AGENTS.md` 的「组件不做决策层操作」）。

### E-4：`invalid-registry` 的「响亮报告」已端到端核实

* 状态：✅ 已确认
* 链路：用例层写 `store.lastValidationResult` + `reportRegistryInvalid` → `views/Graph.vue:91-97` 的 `canvasErrorIssues` 过滤 `severity === 'error'` → 错误面板可见。**不是只落 console**，契约的「响亮报告」成立。

### E-5：改名遗留的过期路径引用

* 状态：✅ 已修（2026-10-02）
* 已修（编排者）：`graph/use-case/export_graphs.ts:91` 的散文注释 `persistence/coordination/export_graphs.ts` → `import_export_graphs.ts`。
* 已修（2026-10-02，经用户许可）：`frontend/src/graph/utils/AGENTS.md:31` 的同名过期路径引用；`步骤/09-持久化P3-操作日志持久化.md:78`（见 `C-5`）。
* 不改（属历史契约 / 历史快照）：`提示词/08.2` 与 `步骤/08` §1 中记录当时写集的行；`发现/03` / `发现/04` / `发现/05` 的历史记录。
* 说明：`AGENTS.md:256` 的 `use-case/export_graphs.ts` **无需改** —— 用例层文件按裁决未改名。

### E-6：`storageError.reason` 被借用为「非存储失败」的占位

* 状态：⏳ 待确认（极低）
* 现象：`NavigationPanel.handleImportFile` 对文件层面三种成因写 `storageError` 时 `reason: 'unknown'`；`WriteFailureReason` 的三个取值均不表示「不是介质失败」。
* 影响：`Graph.vue` 只消费 `message`，故当前无可见影响；与既有导出流程（`reason: result.reason`，其取值恰为 `'unavailable' | 'unknown'`）风格一致。
* 待裁决：是否值得为「非介质失败」扩展 reason（会牵动 `StorageError` 类型），或维持现状并登记为已知语义松弛。

---

### E-7：简化阶段的授权轨迹（供核对，避免「引入时点不明」）

* 状态：✅ 已确认
* 说明：以下两处偏离首版执行结果、由**简化阶段**引入，均经编排者明确批准并写入 `fix-2` 的委派契约（非执行者自行扩 scope）：
  1. `frontend/tests/setup.ts` 新增 `Blob.prototype.text` polyfill + 生产代码退化为单一 `file.text()`（契约预案是用例层回退）—— 见 `E-1`。
  2. `import_export_graphs.ts` 新增模块私有常量 `GRAPH_EXPORT_FORMAT_VERSION` —— 见 `E-2`。
* 另：`docs/开发术语表.md` 的 4 条介质层登记（`persistence/medium/indexed_db.ts` / `writeBatchAtomically` / `createGraphStorageKey` / `MediumListResult`）属 `08.2` 的 `U-1` 遗留项，本轮**已获用户许可**（与 5 个导入标识符同批授权）。

---

## 发现者：@oracle（验证期 · 2026-10-01）

> **验证结论：不通过**（2 条回流项，**均回规划裁决**；核心链路与 12 条验收标准中的 11 条经独立探针证实成立）。
> 验证方式：静态审查 + **13 个临时探针**（已删除，工作树无残留）。契约依据 = 执行时同一份 `提示词/08.3`。
> **回流裁决与落地留待 2026-10-02 讨论**（用户指示），本节点仅登记。

### 已证成立的部分（探针证据）

* `A1`：`invalid-registry` 拒绝 → 注册表**引用与内容均不变**、介质 key 集不变、`baseValidationResult` 仍为 null、拒绝后仍可正常写入。
* `A2`（反证）：**短路前置校验 → 悬空图确实写库 → 复核失败 → base 置位、写入口被阻断** ⇒ 证明「校验前置」是承重门，非空转。
* `B1`：同 id 覆盖时 `registerAllGraphs` 的原地 `set` 确实刷新为新值（`R-17` 路径成立）。
* `B2`：磁盘含损坏图（内存缺该图）不破坏候选与写库后的等价性。
* `C1/C2`（灵敏度反证）：单事务回滚有效；**分两次事务则半写可见** ⇒ 断言对原子性敏感。
* `C3`：2 图信封只触发 **1 次** `writeBatchAtomically` ⇒ 确系委托 `commitGraphs`。
* `E`：polyfill 生效、读取正确、未见与其他测试交互。
* `F2`：**导入是只读态的唯一恢复通道** —— base 已置位时导入仍可写库；若信封合法覆盖了坏图，复核通过后 base 被清空、应用恢复可写。行为自洽（写入后注册表确实变合法），但契约未写此语义。

### R1（**回规划**）：元素形状兜底缺失 —— 契约把形状校验派给「候选校验与后续注册」，但两处兜底均不存在

* 位置：`graph/use-case/import_graphs.ts:105-107`（候选构造/校验）· `persistence/coordination/import_export_graphs.ts:50-55`（判据）· `NavigationPanel.vue:252`（无 catch）
* 现象（探针 `D`；`format` 均合法、判据均返回 true）：
  * `[null]` → 未捕获 `TypeError`（读 `id` 失败）
  * `[42]` / `[{}]` / `[{id:'x'}]` / `nodes:null` → 未捕获 `TypeError: graph.nodes is not iterable`
  * `[{缺 id, 其余合法}]` → **导入成功**，注册表 key = `undefined`、介质 key `graph:undefined`
  * `[{id:42, …}]` → **导入成功**，注册表 key = 数字 `42`（违反 `GraphId = string`）
* 判定：既非「判据不足」也非「候选校验兜住」—— `validateRegistry` 假定入参是 `GraphData`、**对任意 JSON 不是全函数**；而判据又被契约明确禁止深入元素形状。**契约的兜底指派无法由契约规定的实现路径兑现。**
* 后果：`importGraphTree` 自身 TSDoc 承诺「不抛异常」，实际 promise 拒绝；UI 无任何反馈（无 `storageError`、无通知面板）→ 违反「不准任何形式的静默退出」。缺 id / 数字 id 则**静默污染注册表键空间**（两张缺 id 图会碰撞到同一 `graph:undefined`）。
* 待裁决：兜底位置与 reason 语义（候选形状守卫 → `invalid-registry`？判据收窄 → `invalid-envelope`？或显式声明为不支持输入）。

### R2（**回规划**）：写入后的「重注册 + 复核」是 best-effort 且与 store 串行队列存在并发窗口

* 位置：`graph/use-case/import_graphs.ts:114-127`（写库 → `registerAllGraphs` → `validateRegistryOnStartup` → **无条件** `ok:true`）· `useLifecycle.ts:102-123`（枚举失败 early return；原地 `set`）
* 三条残余路径（均经确定性探针构造）：
  1. **F1（介质枚举失败）**：写入成功后 `registerAllGraphs` 遇 `listGraphIds` 不可用 → early return + 仅 console warn → 导入仍 `ok:true`，**内存缺导入图、磁盘有**（用户点新图 → 画布空白）。base 仍 null（不触发只读）。
  2. **G（并发 store 写）**：导入窗口内 store 队列的写（先算新注册表、后替换）与 `registerAllGraphs` 原地 `set` 交错 → **内存丢失导入图**，导入仍 `ok:true`。
  3. **H（并发删除被引用图）**：候选通过 → 写库 → 并发 `delete_graph` 先完成注册表替换 → `registerAllGraphs` 把引用已删图的图注册进内存 → 复核失败 → `baseValidationResult` 置位 → **应用变只读**，而 `importGraphTree` 仍返回 `{ok:true}`。
* 判定：契约第 6/7/8 步把重注册与复核写成「此时应必通过」并**忽略其结果**；对「重注册失败」「复核失败」均未规定返回语义，也未定义**导入与 store 串行队列的关系**。`H` 恰好复现了本步改版要消灭的状态（写库成功但校验失败 ⇒ 只读），只是入口从「内容悬空」变成「并发交错」。
* 真实可达性：探针用门闩放大窗口以证明「顺序可达」；浏览器真实窗口为 IndexedDB 往返毫秒级、`H` 还需用户在该窗口内完成删除操作，**概率无法量化**（登记为不确定项）。
* 待裁决：导入是否纳入 `serialQueue` / 重注册失败是否应返回失败 / 复核失败时的返回与报告语义；若裁定「登记为已知限制」也应写入契约。

### 其他发现（供分类）

* `E-8`（低 · 注释过期）：`tests/import_round_trip.test.ts:92` 注释仍写「jsdom 无 `Blob.text`，读取走 FileReader 回退」—— 已被 `E-1` 的 polyfill 作废。
* `E-9`（极低 · 未对齐）：导入成功路径不清 `storageError`（失败后紧接成功的一次导入会残留旧提示）；`commitBatchToGraphs` 的成功路径会清，此处未对齐。契约未规定。（与简化阶段 @cleaner 的 `§C1` 同源。）
* `E-10`（低 · 行为登记）：重复 id 信封 → 后到者胜，内存与磁盘一致（非缺陷）。
* `E-11`（低 · 程序性）：`handleImportFile` 的连点防护只挡淡出期重复点击，**不挡第二次独立导入**（与 `R2` 同族，未单独探针）。

### 不确定项

1. **真实文件验收**：待人工（`pnpm dev` 导入 `asterism-模型 (1).json`、同 id 二次覆盖、金牌图被拒且仍可写）。
2. **`R2` 的真实可达概率**：无法量化（见上）。
3. **`H` 的用户可见性**：`baseValidationResult` 置位后错误面板是否必然展示 base 校验结果，未逐一核对。

---

## 裁决与落地计划（2026-10-02）

> 本节点记录对 `R1` / `R2` 与产品口径的裁决。契约已同步：`步骤/08` §2 与 `提示词/08.3`（v3）。**回流改动并入 `08.3` 同一次提交** —— `08.3` 尚未提交，不留下「已知不通过」的历史节点。

### V-1：`R1` 裁决 ✅ —— 结构守卫 + try/catch，均归 `invalid-envelope`

* 采纳「零新 reason」方案。守卫判据：每个载荷元素必须是**非 `null` 对象且 `id` 为非空字符串**。
* 定位理由（写入契约）：这不是图语义校验（那归 `validateRegistry`），而是 **`GraphRegistry` 键类型的前置条件** —— 越过即污染键空间（`graph:undefined` / `graph:42`）并在后续遍历抛未捕获 `TypeError`。
* 同时以 try/catch 包住「结构守卫 + 候选构造 + 校验」，兑现 `importGraphTree` TSDoc 的「不抛异常」承诺（v2 实测此处漏出未捕获 `TypeError`、UI 零反馈）。
* **不**改判据 `isSupportedExportEnvelope`（契约 v2 已明写理由：会把「信封判别」与「图数据校验」混成一件事）；**不**改引擎让 `validateRegistry` 变全函数（会把防御塞进引擎）。

### V-2：`R2` 裁决 ✅ —— 纳入串行队列 + 后置条件自检

* 把「候选校验 → 写库 → 重注册 → 复核 → 后置条件自检」整段纳入 `useSerialQueue().runExclusive`，与 store 四入口共享同一队列 → 关闭探针 `G`（并发写交错丢图）与 `H`（并发删除 → 复核失败 → 应用只读）。
* **可行性依据**：`serial_queue.ts` 文件头**明文声明**「通用并发机制，不依赖 GraphData / store / 渲染层，任何需要「同任务内原子」语义的调用方皆可复用」；且 `registerAllGraphs` 不使用队列、`importGraphs` 直写介质 → 无嵌套入队、无死锁。**该文件本轮只复用、不改。**
* 三条后置条件（任一不成立即返回 `storage-failed`，**不得报成功**）：① `importGraphs` 成功；② 重注册后信封内每个 id 均在注册表（关闭探针 `F1`）；③ `validateRegistryOnStartup()` 后 `baseValidationResult === null`（彻底关闭「报成功但应用只读」）。
* `storage-failed` 的 TSDoc 由「介质**写入**失败」放宽为「介质**写入 / 回读**失败」，避免为此新造 reason。
* **不**改 `registerAllGraphs` / `validateRegistryOnStartup` 的签名 —— 二者合计约 20 处调用点，改签名的代价明显高于本层自检。
* 附带结论：`inspectImportFile`（只读预检）**不入队**；预检与真正导入之间的 TOCTOU 由**队列内重跑的候选校验**兜住（预检只是提示性、非权威）。

### V-3：覆盖提示条件化 ✅（用户产品口径）

* 用户指出：`id` 字段对用户不可见 → **不得**无条件提示「同 id 会被覆盖」。
* 裁决：只在导入确会覆盖**已有**图谱时，提示**相应根图的标题**（「因为相同 id 在已有存储的图谱内只会有一份，所以只需要提示一个相应的根图标题即可」）。
* 落地：新增只读预检 `inspectImportFile` → `ImportInspection = { ok: true; value: { conflictingRootTitles: string[] } } | { ok: false; reason }`；冲突 id 沿 `parentGraphId` 向上映射为**所属根图标题**（私有辅助，不上提 `graph/utils/`）。
* 展示：无冲突 → **不显示**警告；恰 1 个 → 给标题；**>1 个 → 给首个 + 数量**（对用户指令的**降级保护**：静默丢弃其余冲突会违反「不准任何形式的静默退出」）。
  * **可达性更正（2026-10-02，@oracle 验证期指出）**：正常导出下**每个信封恰一棵树**，冲突标题去重后**至多 1 个** → `>1` 分支仅在**手工合并 / 篡改文件**时可达。该分支作为**防御分支**保留（保留正确），但初稿把它写成「本项目可达」不准确 —— 例如 `graph-silver` 是 `graph-golden` 的**子图**（同一棵树），不构成两个根图冲突。
* 文案**不得出现 `id` 字样**。
* 预检失败 → 立即经既有通道响亮报告（用户无需等到点确认才知道文件不可用）。

### V-4：简化阶段 3 项报告 → 维持现状 ✅

* 失败文案表按「谁写」分成两半（用例层 2 条 / 组件 3 条）：**维持**。依据：这是「引擎校验失败 → 校验通道；其余 → 存储通道」的**语义分界**；改成全部由用例层写会**破坏与导出流程的对称性**（用户此前明确以对称为设计价值）。
* 两弹窗约 110 行 CSS 近乎逐字重复（`.panel-divider` 在 3 个 scoped 块各定义一遍）：**延后**。依据：会牵动本次禁改的 `GraphExportDialog.vue`，属结构性收口 + 无浏览器截图可验，宜独立小步骤。
* 导入成功后不清 `storageError`：**延后**（见 `E-9`）。依据：与导出流程行为完全一致，属既有模式；要改应两处一起改。

### V-5：其他待办 ✅

* `E-8`（`import_round_trip.test.ts:92` 过期注释）：**并入本次执行**修正。
* `U-4`（`asterism-金牌测试图.json` 的处置）：**仍未决**，不影响交付与验收（验收锚点为 `asterism-模型 (1).json`）；该文件同时是「拒绝导入」路径的真实样本。
* 真实文件验收与提交：**放在改动完成并验证之后**。

---

## 简化期 · v3 增量（@cleaner · 2026-10-02）

> 仅审 v3 增量（v2 已于 2026-10-01 审过）。结论：**1 项必须改，其余可选，无死代码、无过度设计**。

### V-6：`@cleaner` 的必须改项 ✅ 已派落地

* `import_graphs.ts:235` —— `validateEnvelopeAgainstRegistry` 的 doc 写「拆为独立函数以便导入写入段在串行队列内重跑」，但**队列内重跑的是 `validateEnvelopeSafely`**，归因错位。
* 处置：派 `fix-4` 改为准确表述（只改注释）。

### V-7：可选项裁决（4 采纳 / 3 不采纳）

**采纳**（并入 `fix-4`）：

| 项 | 理由 |
| --- | --- |
| `import_graphs.ts:142` 注释强化「队列外已校验一次，此处为 TOCTOU 重跑，**不可删**」 | 该处易被未来读者误判冗余而删掉 —— 删掉即丢掉 TOCTOU 兜底，属**安全属性**，注释成本极低 |
| `:6` / `:67` 「只读预检……不写任何东西」措辞订正 | 与实现不符（见 `V-8`） |
| `:32` 「取值集合与 `v2` 一致」去掉版本指涉 | `v2` 只存在于提示词、代码内不可解析；且属「差分相对叙述」，违反项目注释惯例 |
| `NavigationPanel.vue` 失败分道收口为组件内私有辅助 | 两处同一段逻辑 + 重复长 `@remarks`；父组件本就允许写 `storageError`（与导出路径先例一致），不违反「子组件不做决策层操作」 |

**不采纳**（登记，不落地）：

| 项 | 理由 |
| --- | --- |
| 合并 `toStorageError`（用例层）与 `createStorageError`（`graph_store.ts` 私有） | 跨层 + 文案前缀不同（导入失败 / 保存失败），强行共用需引入前缀参数；见 `E-12` |
| 改 `validateEnvelopeSafely` 的命名（`Safely` 略空泛） | 改动收益低、churn 成本高 |
| 内联 `findConflictingRootTitles`（2 参单次） | 内联会让公开函数变长并混入冲突检测；@cleaner 亦倾向保留 |

* `@cleaner` 明确判定**非过度设计**：`importInspectionSequence`（过期预检守卫，`openImportDialog` 的递增不可省）、`validateEnvelopeSafely`（两调用点）。
* `resolveRootTitle` 的落点经三条独立证据确认**不上提** `graph/utils/`：单一消费者链 + `graph/utils/AGENTS.md` 的「不得只服务单一消费者」+ 它是「注册表-only、同步、遇断裂即停」的**消费者取舍**（对比 `graph_store.ts` 的 `buildGraphPath` 走 registry+持久化、async）。

### V-8：契约自身的一处措辞不实 ✅ 已订正

* 契约（`提示词/08.3` 与 `步骤/08` §2）原写 `inspectImportFile`「只读预检……**不写任何东西**」，但实现中候选校验不通过时会写 `store.lastValidationResult` 并走 `reportRegistryInvalid`（开发者通道）—— 而契约同处又要求候选校验不通过必须写校验通道，**自相矛盾**。
* 处置（编排者）：契约与代码注释均改为**准确**表述 ——「不写持久化、不改图数据；候选校验不通过时经既有校验通道报告」。行为不变（行为本就是已裁决的）。

### E-12：`toStorageError` 与 `createStorageError` 同概念两名（待裁决）

* 状态：⏳ 待确认（低）
* 现象：`import_graphs.ts` 的 `toStorageError` 与 `graph_store.ts:747` 的 `createStorageError` 同型（reason → `StorageError`），命名动词不一致；后者私有且文案硬编码「保存失败」。
* 影响：违反「一个概念一个标识符」的精神；但两处文案前缀不同、且跨层（`graph_store` 与用例层）。
* 待裁决：是否引入带前缀参数的共用构造器，或统一动词。**本轮不动。**

### E-13：后置条件 2 只验「在不在」、不验「是不是新值」（残余窄口 · 交验证期复核）

* 状态：⏳ 待确认（低）
* 现象：`import_graphs.ts:159` 用 `store.graphRegistry.has(graph.id)` 判「信封内每个 id 均在注册表」。若 `registerAllGraphs` 逐图加载时某图读失败被 `continue` 跳过，而该 id **预先存在**于内存，则 `.has` 为真但内存是**旧值** → 该窄口漏过（内存与磁盘静默分叉）。
* 可达性：需「写入成功 + 单图回读失败 + 该 id 预先在内存」三者同时成立，且探针 `F1` 已被后置条件 2 的主路径关闭，此为**残余**。
* 待裁决：是否收紧为「与信封内该图做等价比较」（`JSON.stringify` 往返后键序一致，可比较），或登记为已知限制。**已列入验证期复核项。**

---

## 验证期 · v3（@oracle · 2026-10-02）

> **结论：通过。** `R1` **关闭**；`R2` **关闭**（按契约三条后置条件）；15 条验收标准 **14 条满足**，第 15 条「真实文件验收」标注**待人工**。
> 方式：静态审查 + **21 例临时探针**（用例层 15 + 组件级 6）+ **3 次变异运行**（逐条短路后置条件，源码按 sha256 还原，`fdca1b12…` 一致）。工作树无探针残留。

### `R1` 关闭（探针实证）

* 守卫直接拒绝：`[null]` / `[42]` / `[{}]` / `[{id:''}]` / `[{id:42}]`。
* 守卫放行但 `validateRegistry` 抛 `TypeError` → **被 try/catch 兜住**：`[{id:'x'}]` / `nodes:null`。
* 扩展 6 类（`[[]]` / `[[1,2]]` / 缺 id 其余合法 / `nodes:{}` / `nodes:[null]` / `id:{}`）一律 `'invalid-envelope'`。
* 全部 13 类：**不抛异常**、原始介质 key 集为空、注册表 size 0、**无 `graph:undefined` / `graph:42`**。`inspectImportFile` 同核同结果。

### `R2` 关闭（含变异反向验证）

| 后置条件 | 构造 | 变异（短路该条件） |
| --- | --- | --- |
| 1（`:152` 写库成功） | 写库失败 → `storage-failed` | P1 用例**变红** ⇒ 承重成立 |
| 2（`:162` 信封 id 全在注册表） | `listKeys` 失败 + 新 id → `storage-failed` | P2 **变红** ⇒ 承重成立 |
| 3（`:170` 复核通过） | 磁盘预置悬空图 → `storage-failed` 且 base 置位 | P3 **变红** ⇒ 承重成立 |

* **串行化**：探针 `G`（把门闩卡在导入的 `registerAllGraphs` 枚举窗口、期间发起 `commitBatchToGraphs`）→ 写入被挡在队列外、导入图未被冲掉；无队列时该探针会红 ⇒ **非空转**。探针 `H`（导入飞行中删除被引用图）→ 导入 `ok:true` 且 `base === null`，**v2 的失败态已不可达**；随后该删除被 `applyBatches` 的后置 `validateRegistry` 拒绝，注册表保持合法。
* 附带：跨树引用信封在候选校验即被 `CROSS_TREE_REFERENCE_FORBIDDEN` 拒绝（`invalid-registry`、base 仍 null）⇒ 纵深防御成立。

### 回流建议 1（**非阻塞 · 建议本次提交前收紧**）：`E-13` 经探针证实**真实可达**

* 位置：`import_graphs.ts:162`（后置条件 2 用 `.has` 只验存在、不验值）。
* **E-13a**：单键回读失败（`readString('graph:graph-x')` → corrupted）+ id 预先在内存 → 导入 `{ok:true}`、base null、**内存旧值 / 磁盘新值**。
* **E-13b（更可达）**：**枚举失败**（`listKeys` → unavailable）+ **覆盖写**信封 → `{ok:true}`、`storageError` 为 null、内存旧值 / 磁盘新值。
* 即：后置条件 2 对「新 id」能关闭 `F1`，对「**预存 id**」失效 —— 与 `R2` 关闭 `F1` 的同一类故障，只是入口是覆盖写。
* 建议：**收紧为值等价比较**（`JSON.stringify(registry.get(id)) === JSON.stringify(envelopeGraph)`；已核实 JSON 往返键序一致，正常路径恒真、E-13a/b 恒假，约 5 行 + 1 用例）。若不收紧，**必须**登记为已知限制并写明触发条件。

### 回流建议 2（非阻塞 · 建议登记或顺手加固）

* 位置：`import_graphs.ts:167` —— 队列任务内 `validateRegistryOnStartup()` **无 try/catch**。
* 现象：介质含「JSON 可解析但形状畸形」的既存图时，队列任务以 `TypeError` 拒绝 → `importGraphTree` **违背自身 TSDoc 的「不抛异常」**、UI 零反馈。
* 可达性：需介质含此类畸形数据；应用自写路径不可产出（若存在，启动即先抛），故低。建议登记（低）；若顺手加固则 catch → `storage-failed`。

### 其他发现（已订正或登记）

* `E-14`（低 · **已订正**）：文案表残留「不写任何东西」两处（`提示词/08.3:81`、`开发术语表:224`），`V-8` 当时漏改。已按「不写持久化、不改图数据」订正。
* `E-15`（非缺陷 · **已订正**）：`V-3` 称「多根图冲突可达（dev fixture 稳定 id）」**不准确** —— 正常导出每个信封恰一棵树，冲突标题去重后**至多 1 个**；`>1` 分支仅在手工合并 / 篡改文件时可达（`graph-silver` 是 `graph-golden` 的**子图**，同一棵树，不构成两个根图冲突）。分支保留为**防御分支**，表述已更正。
* `E-16`（低 · 登记给未来引擎任务）：**`validateRegistry` 不校验图级 `kind`** —— 探针证实「缺 `kind`」与「`kind:'weird'`」的信封均 `ok:true` 入库，随后在导航中不可见（`listRootGraphIds` 只认 `kind === 'root'`）。属引擎语义校验缺口（契约已把语义委派给 `validateRegistry`），**非 `08.3` 违约**。
* `E-17`（极低 · 可接受）：`storage-failed` 的回读失败细因统一用 `toStorageError('unknown')`，文案「未知存储错误」不含「回读」语义（契约已放宽 TSDoc，可接受）。
* `E-18`（信息 · 接受的权衡）：`runExclusive` 包裹后，导入飞行期间 store 写入需等待导入完成（含全量介质扫描）；FIFO 无饿死。

---

## 聚焦重验 · v4（@oracle · 2026-10-02）

> **结论：两处改动通过。** 方式：16 例临时探针（14 + 2 补充）+ 1 次变异运行（`.has` 回退）+ sha256 反向还原；官方用例 35/35、全前端 303/303、GE 249/249、`type-check` exit 0。探针已删、无残留。

### `E-13` 关闭（含变异反向验证）

* `E-13a`（单键回读损坏 + 预存 id）与 `E-13b`（`listKeys` 枚举失败 + 覆盖写）→ 均精确 `{ok:false, reason:'storage-failed'}` + `storageError` 置位，**内存旧值 / 磁盘新值被抓住**。
* **反向验证**：把 `import_graphs.ts:165-168` 的条件临时改回 `.has` → 两例**双双变红**（实际返回 `{ok:true}`）⇒ 值等价比较承重成立、非空转。

### 值等价比较的误报穷举 —— 正常路径**全部无误报**

| 情形 | 结论 |
| --- | --- |
| golden 往返 / 介质旧字符串**键序不同** / 注册表来源=启动注册 / 来源=`commitBatchToGraphs` 且同 id 被覆盖 | ✅ 均 `ok:true` |
| 重复 id 且**内容与键序全同** | ✅ `ok:true` |
| **重复 id 且内容不同**（`P6`） / **语义同但键序不同**（`P8`） | ⚠️ `storage-failed`（见 `E-19`） |

* 机理（已核实）：写路径 = `serializeGraphs` 写 `JSON.stringify(信封图)`；`registerAllGraphs` 成功后注册表条目 = 该字符串的 `JSON.parse` → 再 `stringify` 与原串逐字节一致 ⇒ 正常恒真。**只有手工 / 篡改的重复 id 信封会误报。**

### try/catch 未吞显式失败 `return`（5 条路径逐条探针）

* 后置条件 1 失败 → `storageError.reason === 'quota-exceeded'`（**未被** catch 改写为 unknown）。
* 后置条件 2 / 3 失败 → `storage-failed` + `unknown`（3 的探针同时确认 base 已置位）。
* 队列内**重跑校验**的失败 `return`（`P12`，TOCTOU：门闩占队列 + 注入悬空图）→ 精确 `invalid-registry`、`storageError` 仍 null、库不变 ⇒ **未被改写**。
* catch 只接异常：`write` 直接 reject、既存 `nodes:null` 图（`TypeError: graph.nodes is not iterable`）→ 均 `storage-failed`、promise 正常 resolve、**不穿透**。

### E-19：重复 id 信封的行为变化（✅ 已关闭 · 采纳候选 ①）

* 状态：✅ 已关闭（2026-10-02 末轮聚焦重验确认）
* 现象（`P6`/`P8` 探针 + 变异归因）：信封含重复 id 时，行为由 v3 的 `{ok:true}`（last-wins，即原 `E-10` 登记行为）变为 `{ok:false, reason:'storage-failed'}` + 文案「导入失败：未知存储错误」；**而磁盘与内存实际均为「后到」值、`baseValidationResult` 为 null**（写入其实成功了）。
* 判定：**不是静默分叉**（响亮失败），安全性无问题；但 `'storage-failed'` 的契约语义是「介质写入 / 回读失败或队列内残余抛出」，此处**介质完好、内存=磁盘一致**，真实成因是**载荷歧义** → **归类不贴切，会把排查引向存储层**。
* 可达性：真实导出路径有 `visited` 去重（`graph_tree.ts:40-50`，用例层 `export_graphs.ts:119` 委托）→ **产不出**重复 id；仅手工 / 篡改文件可达。
* 候选裁决：① **结构守卫显式拒绝重复 id → `'invalid-envelope'`**（语义最准、响亮且准确；代价：内容全同的重复 id 一并被拒，即 `P7` 从 `ok:true` 变拒绝 —— 属可接受的变严）；② 按「**最后一张**」比较（与 §2.1 第 5 步候选校验及写入路径的 last-wins 语义一致，零新拒绝，保持 `E-10` 行为）；③ 维持现状（仅手工文件可达、失败响亮）。

### E-20：catch 完全静默、丢弃异常对象（低 · 可诊断性回退）

* 位置：`import_graphs.ts:183-187`。
* 现象（`P11b`）：`console.error` 调用数 = 0，`TypeError` 被吞，用户只见「未知存储错误」。
* 判定：契约未要求日志，但相比 v3 的**响亮 rejection** 属**可诊断性回退**；项目有既有开发者通道（`DATA_INTEGRITY_PREFIX`）可复用。可择机补一行。

### E-21：值比较隐含跨层序列化不变量（低 · 无需处理）

* 比较依赖「persistence 写路径 = `JSON.stringify`」这一**未在契约锚定**的假设；若未来写路径换序列化（如键排序）会误报。代码注释已记录（`:162-164`），本轮不处理。

### 验收与架构（本轮）

* 契约符合：两处改动均在允许文件内，无越界；§2.1 后置条件 2、§2.3 两条新增测试项、验收两条新增项均满足。
* 架构：值比较只读 store 公开状态，未新增依赖、未破坏单向依赖；try/catch 仅收敛异常语义。
* `@oracle` 不确定项：两文件为 **untracked**，无法取 v3 基线做机械 diff（改动范围靠通读 + 行为探针 + 全量测试判定，**非 diff 证明**）；官方用例未覆盖重复 id 导入路径（若改判需补用例）。

---

## 末轮聚焦重验 · v5（@oracle · 2026-10-02）

> **结论：两处改动通过，可进入人工验收。** 方式：通读 + 13 例探针 + **8 次变异运行**（每次按 sha256 还原）+ 全量回归。探针已删，无残留。

### `E-19` 关闭（重复 id → `invalid-envelope`）

* 三种变体（内容不同 / **内容全同** / 同语义但键序不同）→ 均**精确** `{ok:false, reason:'invalid-envelope'}`；`writeBatchAtomically` **未被调用**；四个状态槽全 null；注册表 size 0；`listGraphIds()` 与**裸介质** `listKeys()` 均空。
* **反向验证（`M1`）**：删掉重复检测调用 → 官方新用例变红（实测 `storage-failed`），并**复现了 `E-19` 的旧机理**（值比较拿先到者比）。⇒ 检测承重、非空转。
* **顺序**：检测在形状守卫之后、候选校验之前，两道关（队列外 + 队列内 TOCTOU 重跑）都拦。`M8` 把检测提前到形状守卫之前 → 全量仍绿（两条路径同归 `invalid-envelope`，且 `null` 元素抛错也被外层 try/catch 兜住）⇒ **现行顺序更优**（前置条件显式，不依赖外层兜底）。
* **`E-19` 无残留路径**：任何重复 id 变体都到不了写库。

### `E-20` 关闭（队列内异常经开发者通道报告）

* 残余抛出 → `storage-failed`；`storageError` 精确 `{reason:'unknown', message:'导入失败：未知存储错误'}`（**用户可见行为与旧版一致**）；promise 正常 resolve（不穿透）；抛出发生在 `validateRegistry` 内部赋值之前 → `baseValidationResult` 仍为 null（如实登记）。
* **报告恰一次**：`console.error` 1 次，首参含 `[data-integrity]` + `[IMPORT_QUEUE_THROWN]`，次参 `instanceof Error`。
* **无双重报告**（三通道分别计数、互斥）：候选校验失败 → 恰 1 次 `[REGISTRY_INVALID]`；显式复核失败（无异常）→ 恰 1 次 `[REGISTRY_INVALID]`；残余抛出 → 恰 1 次 `[IMPORT_QUEUE_THROWN]`。
* **计数确定性**：官方 20 例 + 探针 13 例重复跑 3 次，33/33 每次全绿 ⇒ 不抖动。
* `M5`（删 report 行）→ 官方用例变红 ⇒ 报告承重。

### 无回归（抽样变异反向验证）

| 承重项 | 反向验证 |
| --- | --- |
| 值等价比较（`E-13a/b`） | `M2` 改回 `.has` → 4 例全红 ⇒ 承重 |
| 后置条件 1 | `M3` 短路 → 红（`quota-exceeded` 丢失、掉到 `unknown`） |
| 后置条件 3 | `M4` 短路 → 红（实测 `ok:true`） |
| 「同标题去重」语义 | `M6` 删 `seen` 分支 → 官方用例变红（多出重复标题）⇒ 未漂移 |
| `R1` 七类载荷 | `P13` + 官方绿 |

* 全量：前端 **304/304**、GE **249/249**、`type-check` exit 0、三脚本全绿。8 次变异均以 sha256 还原确认。

### 新观察（低 · 非阻塞，已登记）

* `E-22`（低 · 测试字面缺口）：`inspectImportFile` 侧**重复 id** 无专属官方断言（新用例只驱动 `importGraphTree`）。共享核心 + 探针 `P4` 已证行为一致 ⇒ **非行为空洞**，契约 §2.3 亦未要求。
* `E-23`（低 · 维护耦合）：`import_graphs.test.ts` 的「`console.error` 恰一次 + `expect.any(Error)`」与「异常经队列 catch」的路由**刻意绑定**（正是契约要求的形态）。若未来引擎把 `validateRegistry` 硬化为**非抛出**，该用例需随重构同步改写。属实现耦合型、非抖动型脆弱。

### 被改动用例的覆盖完整性

* `sub-a` → `sub-a2` 后，「同标题去重」语义**仍承重**（`M6` 反向验证变红）；原用例顺带覆盖的「重复 id」路径由新用例承接 ⇒ **无覆盖空洞**。

---

## 真实文件端到端验收（编排者，2026-10-02）

> 在交开发者做浏览器验收**之前**，先把 UI 层之外的链路用**真实信封**证死（一次性探针，跑完即删；依赖本机绝对路径，不可提交）。

* 方式：构造真实 `File` → 直接调真实用例入口 `useGraphImport().inspectImportFile` / `importGraphTree`（含 `file.text()`、结构守卫、候选校验、写库、重注册、后置条件）跑在 `fake-indexeddb` 上。
* **结果：3/3 通过**：

| 用例 | 结果 |
| --- | --- |
| `asterism-模型 (1).json`：预检无冲突（`[]`）→ 导入 `ok:true` → `loadGraph` 得 **12 节点 / 10 边 / kind=root**；再次预检 → `['模型']`（**用户可见的覆盖口径在真实数据上成立**） | ✅ |
| 同 id 覆盖：先导入 `asterism-模型.json` → 再导入 `asterism-模型 (1).json` → 磁盘内容精确等于**新**文件、且不等于旧文件（两文件内容确实不同） | ✅ |
| `asterism-金牌测试图.json`：预检与导入均 `invalid-registry`（`TREE_REFERENCE_UNRESOLVABLE`）、库为空（`listGraphIds` = `[]`）、`baseValidationResult` 仍为 null（**应用未进只读**） | ✅ |

* 该证据**不可提交**（依赖本机路径），故仅作一次性验收；可提交的等价回归是 `frontend/tests/import_round_trip.test.ts` 与 `import_graphs.test.ts`。
* **剩余项**：浏览器内的真实交互（导航列表刷新、画布渲染 12 节点 / 10 边、覆盖警告的显示时机）仍待开发者人工验收。

---

## 用户验收期发现（2026-10-02）

### E-24：预检失败在**选文件时**上报 → 落在弹窗遮罩的灰底上、不显眼

* 状态：✅ 已裁决（2026-10-02，采纳候选 ①）—— 校验信息**只在确认时**显示，走底部错误面板
* 现象（用户实测）：导入非法信封时，校验信息在**打开文件那一刻**出现，而非**确认导入**那一刻；此时弹窗仍在飞行，`GraphImportDialog` 遮罩 `z-index: 1000` **高于** `NotificationPanel` 的 `998`，且错误面板在画布区 → 校验信息**显示在灰色遮罩背景中**、不显眼。
* 根因：`NavigationPanel.handleImportSelectFile` 在预检失败时**立即**经既有通道上报 —— 这是 v3 契约 §2.2 的**明文要求**（当时作为「用户无需等到点确认才知道文件不可用」的优点写入）。**该判断已被用户否决。**
* 用户要求：校验信息应在**确认导入**那一刻显示。
* 我（编排者）的错误：把「更早反馈」当成了优点，未考虑**提示落点与弹窗层级的可见性** —— 反馈的**时机**与反馈的**可见性**是两个独立维度，早 ≠ 好。
* 候选：① 选文件时预检失败**不上报**（只置 `warning = null`），上报全部留给确认时（弹窗已先关 → 底部错误面板可见、不被遮罩盖住）—— 与既有导出流程一致；② 除 ① 外，再把「文件层面」三种失败改为**弹窗内就地显示**（弹窗不关），只有 `invalid-registry` / `storage-failed` 关弹窗走底部面板。
* 注：**覆盖警告**（成功预检且检出冲突时）仍须停在**选文件时**显示 —— 它必须在破坏性确认之前可见。故预检本身**不能**整体后移。
* **连带要求（由裁决 ① 推出）**：仅改组件**不够** —— `inspectImportFile` 自身在候选校验不通过时会写 `store.lastValidationResult` + 走开发者通道报告，故即使组件不再上报，**选文件那一刻错误面板仍会出现**。因此预检必须变为**真正无副作用**（失败仅以返回值表达），把「写校验通道 + 响亮报告」整体后移到 `importGraphTree` 的失败路径。该要求已同步进契约与术语表。

---

### E-24 重验结论（@oracle · 2026-10-02）与补记

* **修复通过，可进入人工验收。** 方式：独立临时探针（6 类失败输入 + 1 条成功冲突路径）+ 2 轮变异反向验证 + 全量回归；探针已删、源码 md5 还原一致。
* **预检零副作用**：6 类失败输入下，三个状态槽用哨兵 + `toBe` 断言**引用未变**（可区分「未变」与「被清空」）、`console.error/warn/log/info/debug` **全部 0 次**、注册表引用未变、介质前后一致。反向验证（把上报塞回预检路径）→ 3 条用例变红。
* **确认时上报未被削弱**：队列外首次失败 → `lastValidationResult.valid === false` + `[REGISTRY_INVALID]` **恰 1 次** + `storageError` 保持 null + 不写库；队列内 TOCTOU 重跑失败（**真实构造**：卡住串行队列 → 队列外校验已通过 → 插入悬空子图 → 放行）→ 同样恰 1 次 + 不写库。**单次导入最多 1 次报告，无双重报告。** 反向验证（移除两处上报）→ 4 条用例变红。
* **公开契约未变**：所有失败返回的 `Object.keys` **恰为 `['ok','reason']`** ⇒ `validation` **未外泄**；无新增公开标识符。
* **无死路（针对「选文件后不确认即无反馈」）**：确认按钮仅当未选文件时禁用，选中任何文件后即可点；点确认必得反馈。`inspectImportFile` / `importGraphTree` 在 `frontend` 内**仅有**两个消费点（全仓 grep 证实），无旁路。
* **`E-24` 补记（中 · 契约同步缺口，已修）**：`提示词/08.3:75` §2.1 第 5 步初版**漏改**，仍写「共享核心写 `lastValidationResult` + `reportRegistryInvalid`」，与同文件 L56/L85/L122 及 `步骤/08:214` 的「副作用归属」自相矛盾 —— 编辑漏改一处，由 @oracle 末轮 grep「副作用归属」只命中 `步骤/08` 而暴露。**处置：✅ 已修（编排者补同步）。**
* `E-25`（低 · 测试加固建议）：无副作用用例仅 spy `console.error/warn`；探针已扩展至 `log/info/debug` 并全绿 → 建议顺带扩展 spy 集合（行为正确，仅覆盖率加固）。**未落地**（属可选加固）。
* `E-26`（低 · 仓库现状，非本次引入）：仓库无**组件级运行时测试设施**（`vitest.config.ts` 未挂 Vue 插件、无 `@vue/test-utils`）→ E-24 的组件侧行为（选文件失败静默、确认路径写 `storageError`）只能静态核对 + 用例层探针，无法组件级执行。**人工验收实际覆盖该层。**
* `@oracle` 不确定项：`import_graphs.ts` 为未跟踪文件，**无 pre-E-24 基线可做逐行 diff** ——「公开契约与改动前一致」由契约文件 + 24 条承重测试全绿 + 运行时探针共同判定；真实浏览器 **z-index 观感**属人工验收范围。

---

## `simplify` skill 对照实验（2026-10-02）

> **目的**（用户提出）：本项目已有自建的简化 lane（@cleaner），而全局捆绑的 `simplify` skill（`~/.config/opencode/skills/simplify`，**门禁只对 @oracle 开放**）从未被试过。用**同一批未提交改动**让 @oracle 按该 skill 过一遍，看两者差异。

### 方法与结果

* 方法：@oracle 先加载 `simplify` skill，严格按其 5 原则 + 4 步流程 + `When NOT to use` 执行；范围按其第 5 条「Scope to What Changed」限定在改动文件、跳过 `docs/**`；**只读**产出报告。重跑三份相关测试（42/42 通过）作为行为基线。
* 结果：报告 2 项「值得改」+ 9 项「已评估但不值得改」。

### `C-1`（采纳）：「置 storageError + 返回 storage-failed」在四条失败路径逐字重复

* 位置：`import_graphs.ts` 后置条件 1/2/3 + 队列 catch，共 4 处。
* 判定：**采纳**。命中 skill 信号「Duplicated logic」；项目规范「被 ≥2 个函数调用 → 拆为辅助函数」成立（1 参、4 处调用）。行为中性（`useGraphStore()` 与已捕获的 `store` 是同一模块单例，副作用顺序不变），4 条路径均有现存测试覆盖。
* 落地：新增私有 `reportStorageFailure(reason)`；四处改为 `return reportStorageFailure(...)`。
* **我对提案的一处偏离（已如实登记）**：@oracle 的草案保留 `toStorageError`、在其上再加一层 `reportStorageFailure`。我**合并**为单个辅助（把 `StorageError` 字面量内联进 `reportStorageFailure`），理由：合并后 `toStorageError` 将退化为**单调用点的包装**；且「构造 reason→文案」只是一行对象字面量、不构成需要独立命名的概念。连带删除已无用的 `import { type StorageError }` —— **副作用是顺带清掉了 `U-2`（import 组内 inline type 混用）在本文件的一处实例**。

### `C-2`（采纳）：测试标题名实不符

* 位置：`import_export_graphs.test.ts` —— 标题写「**空** graphs 数组也是合法信封」，实际断言传的是**非空**数组（空数组已由上一条用例覆盖）。
* 判定：**采纳**（skill 信号「Generic or misleading names」）。仅改标题、零行为变化。

### `@cleaner` 7 条既有结论的对照复核（@oracle 逐条给出不同定性）

| @cleaner 条目 | @oracle 结论 | 编排者裁决 |
| --- | --- | --- |
| `toStorageError` 与 `createStorageError` 同概念两名 | **不同意定性**：二者是**不同文案域**的两个私有构造器（`保存失败：` vs `导入失败：`），不触犯「别名禁止」；两张表均受 `Record<WriteFailureReason, string>` 穷尽保护，新增 reason 会编译报错 | **采纳 @oracle ⇒ 结案维持**（不再挂待办） |
| `validateEnvelopeSafely` 的 `Safely` 略空泛 | 同意观察、同意维持（改名是纯 churn） | 维持 |
| `findConflictingRootTitles` 2 参单次 → 倾向内联（`U-1`） | **判为规范例外**：两参恰是该概念的**自包含输入**；内联会把 `seen` 去重循环塞进公开函数、把单一抽象层拉成两层混合；项目规范原文是「**倾向**」而非禁止 | **采纳 @oracle ⇒ 结案维持**（不字面执行） |
| `NavigationPanel.vue` 失败分道已收口 | 同意收口正确；「仅 1 调用点」不构成内联理由 | 维持 |
| 两弹窗约 110 行 CSS 重复 | 同意延后，**补一条决定性理由**：变更边界明文禁止本轮改 `GraphExportDialog.vue` ⇒ **事实上不可动**（重复的另一半在冻结文件里） | 延后（理由增强） |
| 失败文案表分三处 | 同意维持（三层/三域各异；`storage-failed` 细因压不进单表） | 维持 |
| 测试 fixture 5 文件各一份 | 同意延后（其中 3 个属未改动文件，按 skill 第 5 条不动） | 延后 |

### skill 的增量价值判定（实验核心问题）

* 增量 **小而真实**：1 个收口（`C-1`）+ 1 个命名 bug（`C-2`），**均为 @cleaner 漏报项**。
* 其余信号要么与 @cleaner 重合，要么被 skill **自身条款**正确挡住 —— @oracle 明确列出了一批「两者都不该报」的过度简化冲动（内联 `importGraphs` 包装、内联 `reportFileLevelImportFailure`、合并 `validateEnvelopeSafely` / `validateEnvelopeAgainstRegistry`、删掉失败分支的显式置 `null`、压缩长 TSDoc、越过边界改 CSS、统一三张文案表）。
* @oracle 的总结论：**「它更大的作用不是『发现更多』，而是把『不改什么』变成可引用的条款」** —— 对已过 6 轮验证、行为敏感的代码，这种**守门**价值可能高于发现价值。

### skill 契约自身的可用性反馈（供工具改进；本项属对**工具**的反馈，非本项目发现）

* **真的可操作**：`1. Preserve Behavior Exactly`（含四个自检问句，本次靠它放行/否决了多项改写）· `2. Follow Project Conventions`（决定性 —— 无它则通用偏好会得出与项目相反的结论）· `Step 1 Understand Before Touching`（逼出「某函数有几个调用点」这类决定内联判断的事实）· `5. Scope to What Changed` · `When NOT to use`（**被评为最超值的一节**：提供了「拒绝报告」的文本依据）。
* **空泛或会误导**：`Would a new team member understand this faster?`（**不可判定**，两名审查者极易得出相反结论 —— 与本仓库推崇「可判定命题」的风格不搭）· `Step 3` 按「编辑器在改」写死，**未覆盖只读审查模式** · `Final-state verification` 无最低证据标准 · 信号清单**缺材料度分层**（嵌套/长函数无阈值；重复逻辑未提示「重复 vs 耦合」的权衡；测试码与生产码未区分）· `Maintain Balance` 的「勿内联承载意义的命名」与项目「多参单次调用→倾向内联」**存在正面冲突**，skill 只给「conventions win」兜底、无冲突判定示例 · `Guidance for This Repository` **一节名不符实**（内容是通用 boilerplate、与 Principles 大量重复，会误导后来者以为已适配）。
* 建议（若要走工具改进）：上述第 2、3、6 条属可落地的契约补强；是否走 `reflect` / `oh-my-opencode-slim` 由用户裁决。

### `U-5`（登记）：引擎与前端共享「沿 `parentGraphId` 上行」算法

* `import_graphs.ts` 的私有 `resolveRootTitle` 与引擎私有 `buildGraphPath` 共享同一算法（前端版多了环防御）。跨包统一需动引擎公开面，**超出本步范围**，仅标记。

### 落地后的门禁（编排者自跑）

* `type-check` 净 · 前端 **306** 用例 · 引擎 249 用例 · 改动文件 eslint 0 / prettier 通过 · `check_dev_terms`（204/0）· `check_architecture_paths`（40/0）· `format_architecture_blocks --check`（14 块合规）。
* 改动范围仅两个文件（`import_graphs.ts`、`import_export_graphs.test.ts`），**未触碰任何已裁决行为**（校验前置 / 串行队列 / 结构守卫 / 值等价比较 / 副作用后移）。

---

## 私有块的组织顺序（`N-1` · 暂不处理，2026-10-03）

### `N-1`：私有函数「置尾」只定了块的落点，没定块内次序

* 状态：⏳ **暂不处理**（用户 2026-10-03 裁决：先登记，不动手）
* **触发**（用户在实际审查 `import_graphs.ts` 时发现）：该文件私有段有 **9 个函数 + 1 常量 + 1 类型**，虽然都按「私有函数放在文件末尾」收在末尾，但**读起来仍乱** —— 因为该规则只规定「块放哪」，**没有规定块内次序**。

**用户的提议**：以函数调用图的 **BFS 序**依次书写模块内部函数；不用 DFS 的理由是「**越顶层的函数越重要**」。

**编排者分析（已与用户讨论，措辞以此为准）**：

* **这是一处必要澄清**：`AGENTS.md` 原文「模块内部辅助函数按**调用链从公开到私有的顺序**排列」是**欠定的** —— 未说 DFS 还是 BFS，也未说同级如何排。用户的提议正是补上缺的半句。
* **BFS 的真优点**：`min-depth` 规则令**被多处调用的助手自动上浮**到最浅层 —— 这符合「越被依赖越靠前」，是 DFS 给不了的。
* **BFS 的三个问题**：
  1. **非全序**：本文件实际分层 L1 = 5 项、L2 = 4 项，同层仍须再定次序规则（建议「在调用方函数体内首次出现的先后」），否则「按 BFS 写」无法落地。
  2. **「深度 = 重要性」有反例，且就在本文件**：`reportStorageFailure` 在 **L1** 却只是三行收口；`hasDuplicateGraphIds` 在 **L2** 却承载 `E-19` 裁决（拒绝重复 id 是本步核心决策之一）。**深度量的是「离公开面多远」，不是「多重要」。**
  3. **父子被层切开**：`validateEnvelopeSafely`（L1）与其三个助手（L2）被隔开 4 个无关项；DFS 的代价是「同级助手远」、BFS 的代价是「父子远」，**只是换一种跳法，无净收益**。
* **建议落点（优于纯 BFS）**：**按关注点分组（组名声明族）+ 组间按「被公开 API 首次用到的先后」+ 组内 BFS 分层**。组界已把「族」划好，BFS 只在组内生效，故不会跨族碎片化，同时保留「顶层在前」。
  * 本文件三组：**不可信输入防线**（两入口共用）· **覆盖冲突检测**（`inspectImportFile` 专用）· **失败收尾**（`importGraphTree` 专用）。
  * 相对现状的改动量很小：**3 条分节注释 + 挪 1 个函数**（`reportCandidateInvalidRegistry` 现卡在两个家族之间）。
  * 该文件现状**其实已经接近**（当前顺序即 DFS 沿调用链、父子相邻）；真正缺的是**组名** —— 读者读到 `resolveRootTitle` 时不知道自己在哪一族。
* **为什么不能「抽出去」**：`graph/utils/AGENTS.md` 明写「**不得只服务单一消费者**」与「不得内置数据读取策略」→ 这些助手消费者只有一个，**定位就是留在这个文件里**。既然不能搬，就得**就地让它可导航**（分节注释）。
* **手法同源**：**组件按 `<template>` 分组**（已写入 `AGENTS.md`）与**模块按关注点分组**是同一招 —— 都是「先声明族，再谈次序」。
* **若正式采用纯 BFS，须写清三条**：① 同层内的次序规则；② 只对函数排序（常量与类型仍按 §就近声明）；③ 接受父子分离并说明理由。

* 候选落点：`frontend/src/graph/use-case/import_graphs.ts`（**动它须重跑门禁**，且**只动顺序、不动一行逻辑**）。

---

## 附：本步已知的既有问题（非本步引入，仅重录）

* `frontend/package.json` / `packages/graph-engine/package.json` 的 prettier 基线（`I-1`）。
* `views/Graph.vue` 的 `vue/multi-word-component-names`（`C-2`）。
* 全仓 `pnpm --filter frontend lint:eslint` 本来就红（台账 §6 第 5 条）；本步已把 `mediator.test.ts` 的 4 处 `as any` 清零。
