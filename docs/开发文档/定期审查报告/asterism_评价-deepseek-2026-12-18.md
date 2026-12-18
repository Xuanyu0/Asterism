# Asterism 项目评价

> 评价时点：2026-12-18，`main @ 53aa2d2`（工作区干净）
> 评价依据：`frontend/src/`、`packages/graph-engine/src/`、`docs/设计/`、分层 `AGENTS.md`、历史审查/步骤文档、Git 历史；实际运行了测试、类型检查、格式检查与三个仓库校验脚本。
> 评价边界：未在真实浏览器中打开应用做交互实测，也未做构建/性能基准；感性体验部分由实现代码、样式与设计文档交叉推断，凡属推断会注明。
> 口径：既评「今天交付了什么」，也评「它作为长期作品的可能性」；两者结论差别很大，因此分开写。

---

## 一、总评

- **一句话**：这是一个「个人研究型长期工程」的罕见样本——设计野心、架构自觉、类型纪律、测试与文档制度都明显高出一般个人项目一个量级；但它目前仍是一台「发动机、变速箱、悬挂、质检线都造得很扎实，整车还没装成」的项目，产品闭环和真实用户体验远落后于基础设施。
- **最值得肯定的一点**：作者不是在堆功能，而是在给「学习状态」造一门形式语言（节点/边/图的语义、认知操作、规则分层、完备性目标），并用一套相当干净的引擎和交互底座去兑现它。这种「先定义语义、再写代码」的自律，在个人项目里极其稀缺。
- **最需要正视的一点**：访问 `pnpm dev` 打开应用，一个普通学习者能做的其实只有「画图」（增删节点/四种边、移动、编辑标签、折叠、根图管理、导入导出、undo/redo、搜索当前图）；真正代表产品价值的认知操作（解构/归纳/内化/发散）与大部分布局操作、AI 学习、笔记库、操作日志树、多选，**要么没有 UI 入口，要么还停在引擎与用例里**。当前所有精致程度几乎都还没有机会被用户感知。
- **三组主要张力**：
  - **能力供给 > 表达出口**：引擎的 `compose/` 已覆盖 4 个认知操作 + 5 个布局操作（部分有完整测试），前端可触发路径只覆盖其中少数；`deconstruct` 工具已注册，但唯一能激活它的旧组件 `GraphModeSelector.vue` 无人挂载。
  - **过程复杂度 > 产品复杂度**：根 `AGENTS.md`（414 行）+ 14 个目录 `AGENTS.md` + 三份术语表 + 230 个被跟踪文档文件 + 多层架构/注释/历史报告，已经构成一个自增长的小系统，且已经出现漂移、旧报告未关闭、术语/host 文档过期。
  - **细节精致度 > 基本流程**：最近 step 21–22 把样式声明、动效、反馈 UI、双模型拆分打磨到非常细；但「能否让用户走完一次认知演化」「从空白到第一张有意义的图」这条路还没有被走通。
- **分维度主观印象（10 分制，非测量值）**：
  - 立意与原创性：**9** —— 概念体系有辨识度与理论野心。
  - 架构与数据完整性：**8.5** —— 分层、事务、持久化、undo/redo 非常扎实，但文档契约与实际例外并存。
  - 代码质量/类型纪律：**8** —— 无 `any`、无 `deep watch`、注释契约意识强；但存在死代码、超长工具文件、遗留双轨与若干真实逻辑缺口。
  - 测试/验证：**7.5** —— 828 个测试全绿、行为导向、介质真实；但无 UI/E2E、无覆盖率门槛、关键失败分支有缺口。
  - 工程流程：**8 / 现状 7** —— 文档驱动、审查、性能诊断方法论极佳；但无 CI、lint 当前 7 个错误、架构图格式检查失败、pre-commit 未入库且不跑测试。
  - 交互与感性体验：**5.5** —— 细节与理念有亮点，但发现性、引导、可达性、无障碍、触屏支持不足，且实际可用功能太少。
  - 作为「今天可交给普通学习者」的产品完成度：**4** —— 仍是技术预览/MVP 骨架。
- **另一句评价**：如果按「个人项目工程成熟度」评，它可能是百里挑一；如果按「产品是否成立」评，目前还没有证据（因为最关键的假设没被放进可操作界面让用户试）。这两句话同时为真，不矛盾。

---

## 二、产品与设计理念

### 2.1 做对了什么

- **从「知识本体」转向「学习状态」**：项目不试图取代笔记/知识库，而是管理学习者与知识之间的状态（虚/实、确定/不确定、依赖/联想）。这个定位避免了「又一个双链笔记」的同质化竞争，也解释了为什么需要图谱而不是大纲。
- **几处真正有品味的抽象**：
  - **虚节点 + 无向虚边**：把「未知」和「猜测有关联」显式建模为可操作对象；「虚节点只能接无向虚边」「一个虚节点最多连一个虚节点」「虚节点固定半径」这些约束是在给「未知域」设防，防止认知混乱指数膨胀，体现的是产品思考而非技术炫技。
  - **边语义的 2×2 矩阵（实/虚 × 有向/无向）**：四种边各有终态/非终态与结构约束，尤其「有向虚边是终态、只用于启发」「无向虚边是唯一可发掘的非终态」——这比绝大多数图谱工具只有「有向/无向」两档强得多。
  - **引用节点（沟通 / 启发）**：子图与父图之间的缝合问题用「代理节点」解决，并明确区分严格镜像（沟通）与可独立归属/位置的投影（启发）。`ReferenceNodeData` 的 C++ 引用语义注释（修改穿透源节点）是一个漂亮的建模选择。
  - **认知操作与布局操作分离**：Cognition 改语义，Arrangement 只改位置但承载「认知距离」这一软属性；「Orbit / Path / Cloud」把布局从算法示意图升格为认知组织方式。
  - **规则分类三段式**：硬性不变量（违反即行为异常，恒跑）/ 语义规则（软件不崩但偏离 `docs/设计/` 定义的强语义，调用方按需调用）/ 偏好规则（与 UX 强相关的阈值，可开关）。这不只是工程约定，而是把「哪些错误该阻止操作、哪些只是提醒」的产品判断形式化了。
  - **AI 的主导权 × 认知源正交矩阵**（Assistant / Analyst / Prompter / Builder）：把 AI 放进「谁主导、认知源在哪」的坐标系里，而不是笼统的「AI 助手」，并坚持「只有用户能建边」「AI 每次最多自动产出一个节点」的认知主权原则。
- **克制而清晰的产品原则**：本地优先、AI 次要、图谱主要、UI 不挤占空间、基本不分栏、低摩擦、显示当前状态、操作结果可鼠标达成。这些原则在 UI 实现里确实能看到影子（隐藏式工具栏、导航卡片自动淡化、拖动吸附、浮空窗拼接式布局、反馈就近指针）。
- **形式化「北极星」**：`00-核心目标.md` 里的「学习状态表达完备性 / 学习演化完备性」虽然目前更像宣言，但它给设计提供了一把可检验的尺；`03-AI与学习系统.md` 的「信息流完备 / 局部可演化完备」也有同样的作用。
- **对「未知」与「学习主权」的态度**：虚节点的掌握过程要求用户自己重组知识、自己连接边；学习结束后由用户决定知识块如何并入图谱。这种「不替用户做认知决定」的设计，比一般「AI 帮你总结并自动插入」的产品更尊重学习者，也更接近真正的学习科学。

### 2.2 设计层面的风险与不自洽

- **概念密度与传播成本**：节点 5 类（实/虚/沟通/启发 + 抽象亚型）、边 4 类、图 4 类、认知 6 操作、布局 5+ 操作、规则 3 级、AI 4 角色……这套语言对作者自洽，对外部用户/贡献者是高门槛；而 README 对外只写了一句话愿景，没有给人一个「30 秒理解为什么需要这些概念」的入口。
- **拼写与术语一致性削弱了专业感**：设计文档中可见 `Arangement` / `Arangment`、`Congnition`、`Bulier`、`Comletness`、`initialtive`、`Distence`、`搜素` 等拼写错误；AI 角色名 `Collabrator` 虽是有意命名（替代 Agent），但英文拼写并非常规 Collaborator。界面与文档混用中英文（Cognition/Arrangement 按钮名 vs 中文「认知/布局」）。这些小瑕疵单独看是小事，但出现在一个以「术语表、术语校验脚本」自豪的项目里，反而显眼。
- **文档时效/层次治理不足**：
  - `docs/设计/图谱设计.md` 指向 `00-核心定义.md`、`01-交互设计.md`、`02-AI与学习系统.md`、`03-UI与笔记库.md`，实际文件已重命名/重排，四个链接全失效。
  - `项目术语表.md` 仍写「MVP 阶段只用 localStorage」，实际图数据已迁至 IndexedDB（视图状态才在 localStorage）；同一份文件里还引用着已不存在的 `项目级 AGENTS.md`「项目架构（严格单向数据流）」标题（现为「项目架构（分层森林图 · 顶层视图）」）。
  - `开发术语表.md` 仍把「认知模式」的代码标识符写成 `'cognition'`，而当前 `ToolId` 已改为开放集合、工具栏配置中并无 `'cognition'` 模式。
  - `设计术语表.md` 未收录后续成形的新概念（知识群/子知识群、中继节点、拼接式 UI、Overlay 视图、批量框选等）；它把导航卡片的 Dock/Expand/Hidden 三态列为术语，而 Hidden（沉浸隐藏）在实现里并不存在。
  - `docs/临时文档/spec/graph-registry.md` 仍描述 Pinia、localStorage、`infrastructure/graph_registry.ts` 等已不存在的实现。
  - `packages/graph-engine/src/index.ts` 的公开 API 注释大量指向 `operation_controller`、`execute.ts`、`spi/persistence`、`applyBatch` 作为 operation_controller 专用等旧世界；`preview_engine.ts` 已不存在，但根 `AGENTS.md` 仍引用它。
  - 历史审查报告未逐条标注「已解决/仍开放」，新读者会误把 8–9 月的快照当作现状；旧报告里还残留 `CLAUDE.md` 等旧命名。
- **概念体系自身的几处未收口**：
  - `01-核心定义.md` 第 12 行仍写旧项目名 **Antinomy**（现名 Asterism），与 README/项目术语表的 Asterism 不一致。
  - 「认知抽象等级用户无法主动修改，仅由知识图谱系统决定」与「解构就是把节点抽象等级加一、归纳取最高+1」字面冲突；实际含义应是「用户不直接填写数字，操作派生等级」。
  - 节点属性同时写了「名称」与「浮空标签」（后者 ≤30 字符、代替原名），但后文与实现都只有一个 `label`；标签/摘要/边标签长度上限（30/80/10）在引擎与 UI 中都未校验。
  - `03-AI与学习系统.md` 一边标「图 AI（此部分，MVP 需实现）」，一边在文末写「MVP 阶段结束后才考虑单轮学习功能以及相关智能体」；`04-UI与笔记库.md` 的 Overlay 视图/笔记库标为 MVP，而 `灵感.md` 又在考虑移除常识层与笔记库——MVP 边界仍在摇摆，缺少一份带验收判据的唯一范围表。
  - 「完备性」命题（表达/演化/信息流/局部可演化）没有可检验的判据与边界（哪些认知过程算 T？），作为北极星很好，但作为规格无法验收；`05-规则分类.md` 的「一致性：（暂时为空）」也仍留白。
  - 设计规则与实现/默认值不一致：
    - `05-规则分类.md` 写「新建图谱时默认开启所有全局规则」「规则配置表跟随根图谱存储」；实际 `DEFAULT_PREFERENCE_RULES_TABLE` 默认关闭三条节点数量规则（测试明确断言默认关闭，提交历史有 `fix(engine): disable node count limits by default`），且没有每根图的规则配置存储与 UI。
    - `06-交互逻辑.md` 的默认模式按钮、`Ctrl+\`` 聚焦切换、Tab 模式切换、滚轮/数字键按焦点路由、Q 键匹配、Enter 确认预览、Esc/右键优先级（通知面板 > 预览 > 工具）等，大部分未实现，且「Esc 应取消预览回到工具」与当前实现「Esc 直接退出工具」语义冲突。
    - `07-操作回溯.md` 的操作日志树/侧边栏/时间跳跃/持久化尚未落地；当前只有内存版 undo/redo。
    - `04-UI与笔记库.md` 的 Overlay 视图（沉浸/笔记/未掌握/知识群/抽象树）、笔记本、AI 开关、统一搜索范围（当前根图+所有子图，匹配走 GraphEngine）均未实现；当前 SearchPanel 只搜当前图且在组件内本地 computed 过滤，绕开了引擎现成的 `searchNodes`。
    - `08-拼接式UI.md` 的「标题卡片 + 功能面板 + 上下两个圆形确认/取消按钮」只实现了一部分；当前浮空窗只剩标签编辑（摘要编辑被移除了，代码注释明说），「切换功能未实现」仍挂在模板上。
    - 设计隐喻「度数越大越不易遗忘」没有任何时间/复习维度支撑；如果产品要认真表达「学习状态」，未来需要决定是否引入时间与检验，否则「学习」只是一张静态认知地图。
- **产品定位尚未收敛的三岔路**：认知地图编辑器 / 学习进度仪表盘 / AI 学习协作器。三者对 UI、数据、验证指标的要求不同：
  - 现在实现最接近「认知地图编辑器」，但主卖点（认知操作）尚未可操作；
  - 若要做成「学习进度器」，缺少时间、复习、掌握度、检验；
  - 若要做成 AI 协作器，后端全空、AI 入口无。
  - 建议明确 MVP 只押注其中一条主线，再把其它设计作为后续能力；当前文档同时承载三条线，导致完成度被摊薄。

### 2.3 设计 → 落地的差距清单（截至当前 HEAD）

- **当前 UI 实际可达的能力**：
  - 画布：中键平移、滚轮缩放并显示百分比、右键/Esc 退出工具、Ctrl+Z / Ctrl+Y（无鼠标可达的撤销/重做按钮）。设计稿中「默认模式左键拖拽平移依然有效」并未实现。
  - 常驻工具栏：添加实/虚节点、添加四种边、删除、移动（D/E 快捷键）、折叠（`visible: false` 隐藏入口）；双击节点进入子图/源图（前提是存在抽象/引用节点）。
  - 默认工具：单击节点/边开浮空窗，编辑标签（节点摘要编辑已移除）；悬停节点标签聚焦。
  - 导航卡：Dock 面包屑（点击跳转）、搜索当前图、根图列表（切换/重命名/级联删除/新建）、导出/导入信封；卡片可拖拽、吸附、自动淡化。
  - 错误/通知：画布错误/存储错误面板、渲染硬件提示、工具通知面板（带取消）。
- **引擎/用例已有但当前 UI 不可达（或仅作占位）**：
  - 认知：`deconstruct` 工具已注册但没有任何挂载的 UI 入口能激活它（`GraphModeSelector.vue` 全仓无人引用）；`induce` / `internalize` / `diverge` / `explore` / `unearth` 只在 `ui/operation_controller.ts` 中有旧链路或空实现。
  - 布局：`adjustDistance` / `adjustOrbit` / `orbit` / `pathLayout` 只在引擎与测试中；前端仅有单节点移动。
  - 操作日志：仅内存 undo/redo，无持久化、无分支树可视化、无时间跳跃。
  - 多选/框选：`selection.ts` / `box_selection.ts` 与 `feature-tools/AGENTS.md` 描述的「渲染层提供框选」并不存在生产消费者；目前所有多选相关步骤仍为待办。
  - 搜索：引擎 `searchNodes` 无前端消费者；当前搜索仅当前图、最多 8 条、大小写不敏感本地过滤。
  - 常识层 / 知识块 / 笔记库 / AI：数据模型有 `commonLayer` / `learningBlock` 与 `noteLink`、`summary` 字段，但无完整交互与展示链路。
  - 节点数量限制：引擎有偏好规则（50/100/150），但默认关闭且无 UI 开关/提醒；「超过 150 拒绝添加」当前不会发生。
  - 语义编辑：节点空标签在新增时有 gate，但编辑既有节点允许清空（`default_tool.ts` 的豁免清单自认不调 `validateEmptyLabel`）；边标签编辑无长度校验；摘要/笔记链接无编辑入口。
  - 设计明确但实现缺位：抽象节点正多边形形状、虚节点固定半径 r₀（目前统一按度数放大）、沟通边一端半悬空渐隐、子图展开动效、删除确认（当前 delete 单击即删，抽象节点递归删除也无确认）、标签/摘要/边标签长度上限。
- **P3 路线图自身也承认**：日常开发文档总纲里 01 多选、02 认知、03 布局、04 操作回溯（部分提前做了 010）、05 错误反馈、09 日志持久化、10 事件归属、11 预览改造、12–14 多选、18 输入自洽、20 用户交互说明、`P3/012` 时间跳跃等均未完成或待规划；最近实际完成的是 17、19、21、22。这说明当前这个时点的项目形态是「底座冲刺后的过渡态」，不是最终形态——评价应给予这个时间性以理解，但也要指出眼下对外展示会造成的预期落差。

---

## 三、架构与分层评价

### 3.1 骨架与依赖方向（强项）

- **分层确实是单向的、可讲述的**：`input`（唯一原生监听）→ `feature-tools`（mediator 协调、工具闭包、能力/预览/视觉声明）→ `graph_store`（唯一事实源、四入口）→ `@my-project/graph-engine`（纯函数引擎）→ `persistence`（介质/类别/协调三层）；渲染层 `cytoscape/` 不反向 import 业务层，引擎不依赖 Vue/DOM/前端。静态扫描基本支持这些命题（引擎内无 Vue/`@/` import；`import 'cytoscape'` 只在 `cytoscape/` 与测试）。
- **「唯一入口」的架构纪律不是口号**：
  - GraphData 写入收敛在 `graph_store.commitBatchToGraphs`，工具经 `useGraphOperation` 进入；UI 层对图数据的修改基本看不到裸写。
  - 原生监听只在 `event_capturer.ts`；页面其他部分没有零散 `addEventListener('pointermove'...)` 来抢事件（组件里的 document 监听只处理面板关闭/快捷键）。
  - 持久化介质字面量只在 `medium/local_storage.ts` 与 `medium/indexed_db.ts`，还有 `storage_boundary.test.ts` 用源码扫描强制这条边界；ESLint 有 `persistence/entry-only` 禁止绕过桶入口。
- **数据流声明「引用替换 + 浅层 watch」**：`graph_store` 用 `shallowReactive` 持有注册表引用；图变更走新 Map/新图对象引用替换；`graph_view_projection` 用浅 watch 订阅 `graphView`。全仓没有 `watch(deep:true)`，没有 `any`，没有生产 `console.log`，没有 `@ts-ignore`（仅两处受控 `as unknown as` 处理 Cytoscape 私有类型）。这些指标在个人项目里属于非常高的纪律水平。
- **清晰的角色划分与架构图语言**：把每层写成三元组（`≝` 定义 / 关系符实现 / `s.t.` 契约），并区分【枢纽】（`graph_store.ts`、`useRenderer.ts`）与【协调者】（`mediator.ts`、`Graph.vue`）；配合 `check_architecture_paths.py`、`check_dev_terms.py`、`format_architecture_blocks.py` 把部分文档可校验化。这套「架构即可审查文本」的实践非常有方法价值。
- **可解释的取舍（注释里写「为什么」）**：例如 `serial_queue.ts` 不用 Promise 链的理由、`binding_match.overlaps` 的维度正交反例、`cy_element_mapper` 为何必须拷贝 `position` 避免预览写穿 store、`viewport` 缩放为何可逆、`cy_popper` 为何不注入 flip/shift、`persistence` 读损坏为何「从宽」、`graph_data` 读不到为何不能当「没有数据」。这些不是复述代码的注释，而是维护者和未来 AI 真正需要知道的设计依据。

### 3.2 数据完整性与事务模型（强项 + 少数缝隙）

- **事务模型的三层保障**：
  - 引擎前端：`applyBatch` 的 validate-all-first + Phase 3 后置不变量；`applyBatches` 跨图统一循环、批级契约校验、注册表级森林/树不变量；失败整批丢弃、返回原注册表引用。
  - 状态层：四入口共享 `serialQueue` 串行；先持久化后替换注册表（落盘失败内存不前进）；`baseValidationResult ≠ null` 阻断写入；日志同时保存正向批与逆元批。
  - 持久化层：IndexedDB 单事务原子批量 put/delete（测试用真实非法 key 触发事务 abort 验证回滚）；破坏性读取（`corrupted`）与正常缺失（`missing`）分开；写失败 reason 翻译在介质层，上层只见判别联合；`storageError` 与 `lastValidationResult` 是两条独立通道。
- **导入/导出是这套模型里最用心的部分之一**：信封解析 → 只读预检（无副作用、含冲突检测）→ 确认时在串行队列内再跑一遍（关闭 TOCTOU）→ 候选注册表校验前置（防止「写成功但校验失败导致应用只读」）→ 写库 → 重注册 → 值等价复核 → base 复核 → 后置条件失败统一收口到 `storage-failed`。这是超出大多数个人项目数年的数据安全意识。
- **undo/redo**：正逆批双存，图内与图级操作都纳入逆元序列；视图所在图被注销时有父图 hint / root 兜底；有真实的「分支后 redo 失效」与「多级撤销」测试。虽然还没达到设计里的「树状时间跳跃 + 日志持久化」，但机制底子是对的。
- **语义规则的「义务在调用方」治理**：`semantic_gate.ts` 统一假想态组装 + 错误上报，并在文件头维护「有意不调用语义规则的豁免登记」；这种把「为什么绕过」显式写出来的做法，胜过把规则塞进每个操作里导致僵硬。
- **已发现的缝隙**（详见第九节）：
  - 若 entry 中所有 log item 都因 registry 解析失败被跳过，`applyLogEntry` 仍会把 cursor 前移并返回成功（「undo 成功但图没变」）；
  - 日志无上限、每条正逆批携带 complete graph 快照，长会话内存会持续增长；
  - `graphLevel` 日志组装按「首个操作的 graph.id」归组，假设了每个 graphLevel 批只涉及一张图（当前 compose 大体如此，但类型/批构造器并未强制）；
  - 信封导入写库后若后置条件失败不回滚（返回失败但库已变）；
  - 若干「忽略提交结果」的用例层方法：`createRootGraph` 失败仍返回 id、`deleteGraphTree` 失败仍清 `lastActiveRootId`、`ensureWorkspaceRoot` 失败仍返回新 id（详见第九节）。

### 3.3 交互 / 工具 / 渲染的系统化程度（强项）

- **把「交互」做成了操作系统，而不是事件回调集合**：
  - 声明侧（条件）与运行期侧（观测）是完全不互相派生的两类类型，唯一桥是 `matches`；模式可取通配、观测永为真值；命中种类和修饰键在声明侧可通配。
  - 绑定是数据：每个工具的表是 `Map<subTool, Binding[]>`，注册期校验顶层表/子工具表齐全，装配后对「表内、表间、全局表」做全量重叠断言（重叠就抛错，避免首命中吞掉后一条）。
  - 工具是上下文闭包：`activate/deactivate/subTool` + 每工具一份选中集（能力预留）+ 自己的 visual 声明 owner；`preview/` 只做纯函数模拟（clone → applyBatch → 预览图），不写持久化；视觉变化走 `declare…Style` 的语义效果族，值集中定义，退出用「成对声明」而不是自动倒推。
  - 渲染层只暴露相机/命中/样式原语，不暴露裸 cy；`declareStyles` 实现 owner 覆盖顺序、完整集合替换、按属性类型插值、sync 后补间存活判断与声明重放——这是把「视觉状态」当作可组合声明而不是命令式副作用的成熟设计。
  - 输入层的细节密度非常高：`event.buttons` 位掩码差分而非依赖第二次 `pointerdown`、8px 单击位移阈值、和弦按下/释放、画布外拖入、指针中止三源（pointercancel / lostpointercapture / window blur）、`isComposing` 输入法、控件内按键不冒泡、非 passive 滚轮防默认滚动、`prefers-reduced-motion`（部分路径）。测试覆盖到约 40 个捕获者行为用例，且标题是完整中文行为句。
- **性能与体验的「方法」而不只是「结论」**：中键拖拽跟手性诊断报告是一个教科书级的性能调查（探针指标、空白页基准、GPU 分配对照、排除清单、方法局限），最终定位到浏览器 GPU 分配而非项目代码，并只保留结果等价的 CPU 收益优化（平移期间跳过命中）。这种「先证明不是我的问题，再删掉无效优化」的克制很难得。`pan_latency` 探针、`render_hardware` 检测提示、点阵背景层、`shouldResolveHit` 平移期跳查，都是这种文化的产物。
- **具体交互细节做得好的地方**：
  - 浮空窗只做 opacity 淡入淡出，避免锚定位置在动画中漂移；窗外左键「视为保存且把这次手势原样传给下层」；窗外右键取消；Enter 保存 / Ctrl+Enter 换行 / Esc 取消；输入法选字中 Enter 不算确认；Ctrl+Enter 在 textarea 内换行。
  - 切换工具时自动关浮空窗并清校验结果；切换图时停用工具（防选中集指向旧图）。
  - 指针反馈跟随指针、移出画布提前淡出、移回不复现；画布反馈按模型坐标锚定、视口变化重投影；提示徽标按工具+子工具作用域重建并在同坐标跳过写入。
  - 工具栏按钮 hover 高亮、按下位移、整条悬停时才显快捷键 kbd；快捷键支持数字位置绑定 + D/E 字母；`toggleTool` 再次点击取消。
  - 导航卡片可拖拽、边缘吸附、闲置自动淡化、展开面板随视口位置向上/向下弹出、箭头方向始终指向下一次运动方向；重命名输入框失焦确认时避开「点击铅笔/删除按钮」导致误提交。
  - 删除工具改成悬停高亮 + 单击即删（低摩擦），移动工具拾取吸附 + 取消回弹补间 + 碰撞警示。
  - `prefers-reduced-motion`、`aria-hidden`（kbd）、固定的 `transform` 定位避免布局抖动、`font-display: swap`、可变字重字体覆盖基本汉字区、`cy.animate`/CSS 分层动画等。

### 3.4 架构代价、契约偏差与结构性债务

- **四重事实源（设计文档、AGENTS、术语表、代码注释）已经漂移**：维护成本不是线性的（见 2.2 的清单）。项目对此有部分自动化（路径/术语校验），但检查不到语义漂移：`check_dev_terms.py` 只保证「标识符存在」，`check_architecture_paths.py` 只保证「路径存在」；`format_architecture_blocks.py --check` 当前还失败 4 行（AGENTS.md L321–L325）。这印证了历史审查报告里「架构图双向审查」自己承认的局限。
- **「契约」与「实现」之间的几个正式裂缝**：
  - 根 AGENTS 的 `s.t. (store 公开合法入口 ⟺ 四入口)` 过强：实际上用例层与组件会直接写 `lastValidationResult`、`storageError`、`baseValidationResult`；这是合理的状态字段写口，但命题没有刻画它们。
  - `s.t. GraphData 变更走引用替换`：`registerAllGraphs` 与 `importGraphTree` 调用 `registerGraph` 对 `graphRegistry` Map 原地 `set`，不触发 `shallowReactive` 的顶层引用更新；在「导入覆盖当前视图图」等场景下 `graphView` / 投影 watch 可能保持旧对象（静态推断，值得运行时验证）。
  - `s.t. baseValidationResult ≠ null ⇒ 拒绝一切写入`：导入路径的 `importGraphs` 直写 IndexedDB 前没有检查 base 守卫，只有写后 `validateRegistryOnStartup` 复核；按当前候选校验前置逻辑，通常会被候选校验提前拒绝，但字面契约存在例外。
  - `s.t. (store 四入口 ∨ 信封导入) ⇒ 经 serial_queue`：导入内部的 `registerAllGraphs` 在队列内；但启动路径的注册/启动校验与兜底建图并不在同一个串行任务里（UI 未挂载时风险低，仍是例外）。
  - 「汇总持久化层不依赖上层」成立；但 `listRootGraphIds` 会反序列化全部 GraphData 以读 `kind`，注释自称「领域查询暂留存储职责」；`useNavigation.deleteGraphTree` 依赖 `useGraphOperation` 仅为错误上报，产生用例层横向耦合。
- **层间例外与「编排泄漏」**：
  - `components/AGENTS.md` 自己列出 4 项例外：`NavigationPanel` 直接调用用例写入口、`GraphModeSelector` 直连 controller/mediator、`GraphFloatingWindow` 读 mediator default 状态并回调 handler、`GraphNavigationCard` 使用 mediator 与 `goToGraph`；`Graph.vue` 承担「切换图后停用工具」「启动时序」等跨域编排。
  - 工具直接 import `useRenderer`（预览通道）与引擎 compose 函数（`move_node` 直接调 `moveNode`、`delete` 调 `deleteAbstractNode`/`deriveNodeForm`、`add_node` 调 gate）；按 AGENTS 的「业务逻辑归用例层」这是漂移，但同时也避免了为每个工具造一层薄用例。是「务实」还是「违宪」，取决于未来协作规模；当前需要一个明确的裁决，否则规则会持续失去约束力。
  - 架构图/文档的「能力」描述超前于实现：`feature-tools/AGENTS.md` 说框选由渲染层提供、选中集每个工具一份、绑定表独立 `bindings.ts` 且一行一条不折行；实际 `selection.ts`/`box_selection.ts` 是零消费者死代码、渲染层没有框选原语、只有 `default_tool/bindings.ts` 独立存在——其余绑定全部内联在 `toolbar/config.ts`、`cognition/config.ts` 且多行折行（`.prettierignore` 也在豁免这些 config）。文档写的是「应该」，代码是「现状」，却没有像「已知风险」那样逐条注明，读者会被误导。
  - `operation_controller.ts` + `GraphModeSelector.vue` 双轨遗留：`GraphModeSelector.vue` 是孤儿组件（无引用），却仍包含 `controller.induce([])` / `internalize([])` 这类空数组假接线；`operation_controller.ts` 的 `explore`/`unearth` 还是空函数，`induce/internalize` 无测试。这是 P2 时代就点名的最高优先级遗留之一，至今仍占据注意力。
  - `types/cognitive_operations.ts` 被 `index.ts` 导出但全仓零消费者（仅自身与 `index.ts` 出现），是引擎的「死类型」；`searchNodes`/`replayGraph`/`replayToStep`/`adjustDistance`/`adjustOrbit`/`orbit`/`pathLayout` 等公开 API 前端零消费。它们有测试兜底，但属于「为未来预建」的 YAGNI 边缘；配合「引擎测试很全」的情况，会制造一种「能力都已就绪」的错觉。
  - **输入层两个公开能力未接线**：`capturePointer` 与 `recomputeHit` 只在测试里出现；`input_wiring.ts` 不调它们。据此推断：图同步/切图后指针未动时，`inputState.hit` 可能仍是旧元素的命中（stale hit）；拖拽出浏览器窗口外时也可能依赖 blur/pointercancel 收尾。这是「设计得很好但最后一根线没接」的典型。
- **全局单例与测试接缝**：store、serialQueue、mediator、renderer、feedback、viewport、inputState、每个工具……超过 10 个模块级单例；测试依赖 `resetGraphStoreForTests` / `resetSerialQueueForTests` / `resetMediumForTests` / `vi.resetModules()` 等逃生口。对单页单画布 SPA 这是合理且直接的选择，但它带来三个成本：测试隔离脆弱（跨用例残留 localStorage `lastActiveRootId` 等）、多实例/SSR 无路、配置文件与单例顺序耦合（`setGlobalBindings` 首注定稿、mediator watch 依附首次 effect scope）。`hintBadge` 在 mediator 销毁/视图卸载时没有对称 dispose，`useRenderer.mount()` 也没有重复挂载守卫——HMR/重挂载有泄漏风险（静态推断）。
- **复杂度与上手成本**：一个简单的新工具要同时理解/改动：`types.ts`、族 `config.ts`、binding builder、工具 handler、预览纯函数、效果族注册、测试与可能的视觉常量；一个视觉状态要理解 owner 覆盖/完整集合/补间物化/退出成对声明。对内行/作者这批接口是清晰的，但对新协作者、以及 6 个月后的自己，这是很陡的坡。建议保留这套机制，但补一份「从零新增一个工具」的 walkthrough 与「概念一页纸」。
- **包与资产**：`@my-project/graph-engine` 直接消费源码（无构建产物），好处是零同步成本；坏处是任何使用方都必须经过 monorepo 的 tsconfig/vite 配置，也无法独立发布。前端打包了 14MB 的 `SourceHanSansSC-VF.ttf.woff2`（仓库最大文件），首屏字体加载成本值得关注（虽然 `font-display: swap` 缓解了阻塞）。
- **开发工具进生产**：`main.ts` 无条件副作用导入 `@/dev/bootstrap` 与 `@/dev/pan_latency`，未用 `import.meta.env.DEV` 包裹；生产 bundle 会暴露 `window.bootstrapDevTools`（可创建测试图）与 `window.panLatency`，并注册 3 个全局 pointer 捕获监听（`pan_latency` 总是挂 window 监听，虽默认不启用）。功能上无大害，但既不专业也增加生产面；`frontend/project_status.txt` 过期快照被跟踪、`frontend/README.md` 仍是 Vite 模板、`backend/` 只剩被忽略的 venv，都是仓库卫生的小毛刺。

---

## 四、GraphEngine 细评

> 本节的完整实证来自对 `packages/graph-engine` 的专项调研（源码、测试、规则、时间戳、逆元、边界）与作者的架构文档核对；未逐行读完全部 7000 行，但覆盖了公开 API、核心事务、规则、derive、replay、reversal、compose 代表与测试分布。

### 4.1 它是什么

- `packages/graph-engine` 是一个约 7000 行、零运行时依赖（除 TypeScript 工具链）、无 DOM/Vue/IO 的纯函数引擎；直接以源码被前端消费（`main`/`types` 指向 `./src/index.ts`）。职责限定为「GraphData 状态迁移的唯一入口」：原子操作 → 批事务 → 多图注册表 → 编排（compose）→ 校验（不变量/语义/偏好）→ 派生值。
- 已实现的操作面比前端 UI 完整得多：图内 9 种原子操作（add/delete/update node/edge、move、collapse/expand dependency 等）、图级 3 种（add/delete/update graph）、4 个认知 compose（deconstruct/induce/internalize/diverge）、5 个布局 compose（moveNode/adjustDistance/adjustOrbit/orbit/pathLayout）、2 个删除 compose（deleteAbstractNode/deleteGraphTree）、基础设施（碰撞、节点半径、placement、search）。

### 4.2 亮点（具体）

- **事务与不变量体系成熟**：
  - `applyBatch` 的 validate-all-first + Phase 3 后置不变量；`applyBatches` 在一个循环里统一分派图内批/图级批，任何一批失败就整批丢弃并返回**原注册表引用**（不是半新半旧），这是「原子性」的正确实现。
  - 图级操作写后对写入图跑 Phase 3，批循环结束对注册表跑一次森林级/树级不变量（孤儿/环/跨树引用等）——两层校验职责分得开。
  - `checkInvariants` 的判据三段式（不变量/语义/偏好）在每个规则文件头都写明；硬性规则恒跑无开关，偏好规则默认缺省 `true`（当前表里三条节点数量规则被显式关闭），语义规则由调用方按需调用，义务清晰。
  - 硬性不变量 7 条（节点/边 id 唯一、自环、重边、边源/目标悬空、引用一致）+ 偏好规则 4 条（虚节点邻接上限与节点数三档）+ 语义规则多条 + 注册表级森林/树不变量；各检查函数小、单测覆盖到「单侧/双侧 code 不重复上报」「硬性规则传 false 仍检出」「DAG 无环/有环」「重边/反向边」「悬空边」「节点数三档」等边界。
- **逆元与回放设计干净**：
  - `createReversalInGraph` 覆盖全部 9 种图内操作；对信息丢失操作（delete/update/move/expand）保存完整前状态快照，对 add/collapse 只记 ID；删除节点时级联捕获引用节点与相关边，并在逆元里先恢复节点（degree 归 0，再由边恢复）再恢复边——顺序依赖处理正确，注释也解释了「为什么 degree 归零」。目标缺失时改为抛异常而不是静默返回空（修复了旧报告指出的「undo 静默 no-op」）。
  - `replayGraph`/`replayToStep` 纯函数、钳制步数、可选 executedAt；时间戳语义写明「回放时刻」，与逆元快照恢复历史时间戳的分工清晰。
- **派生值（derive）的方向正确**：`form` 与 `abstractionLevel` 从 `childGraphId` 结构推导，不再持久化死字段，避免与结构不一致；`ReferenceNodeData` 的 `abstractionLevel` 解引用源节点推导，支持跨图透明投影。
- **data model 的 discriminated union 质量高**：`NodeData = KnowledgeNodeData | ReferenceNodeData` 两级判别（role → kind / referenceKind），`EdgeData` 的 kind×direction 二维；`degree` 是持久化字段但逆元/执行时仔细维护；`FoldedDependencyState` 明确是「数据层折叠」而非交互模式（注释特意区分）。
- **编排层（compose）的边界守住了**：纯函数、只产 `{ batches, issues }`/`{ operations, drafts, issues }`、不执行、不碰 store/registry 状态（registry 仅作查找参数）；`deconstruct` / `induce` / `internalize` / `diverge` / `deleteGraphTree` 的跨图批次大体按「节点 → 边」「add_graph → 填充 → 父图」排布，批序原因写在注释里；但 `internalize` 的递归/迁移与 `induce` 的输入对齐仍有缺口（见 4.4）。
- **基础设施的可复用性**：碰撞检测、placement（带随机重试的放置）、节点半径单源公式、搜索、遍历工具被引擎与前端共享；`computeNodeRadius` 与前端半径覆盖表一致。
- **公开 API 有意识收口**：`index.ts` 把导出分成 apply/applyBatches/replay/reversal/compose/infrastructure/semantic/derive，注释写明「execute/sync/placement/geometry 不导出」「compose 只产出不执行」；对引擎这个纯包而言这是正确的封装姿态。

### 4.3 问题与风险（具体）

- **注释/文档漂移在 `index.ts` 最集中**：文件头仍按旧世界写「消费者：operation_controller」「7 类导出」，正文引用 `execute.ts`、`spi/persistence`、`applyBatch` 的旧调用方式；`types/cognitive_operations.ts` 整份导出（Explore/Unearth/Deconstruct/...、CognitiveResult）实际零消费，是死类型。一个「完全纯、完全可测」的包最容易积累这种注释腐化，因为它不影响编译与测试。
- **compose 与 core 的接口风格不完全统一（历史遗留）**：认知 compose 返回 `{ batches, issues }`，布局 compose 仍返回 `ComposeResult`（`operations + drafts + issues`）；前端为布局走 `splitOperationsIntoBatches` 绕一圈，而认知直接传 batches。诊断文档早指出 P-2（契约漂移），是否已完全统一需以当前代码为准；对新读者而言，读完 4 个认知再读 5 个布局会疑惑「该仿照哪一个」。
- **纯函数边界上的两处实用妥协**：
  - `applyBatches` 的 `executedAt` 必传（好），但 `replayGraph`/`replayToStep` 仍允许缺省走 `new Date()`；`replay.ts` 文档明确允许，而预览层（前端）又直接 `new Date()`，与 `AGENTS.md` 声明的「`new Date()` 仅存于 replay 与 commitBatchToGraphs」不一致（见第九节）。
  - `placement.ts` 的碰撞重试与 `internalize.ts` 的 while 重试使用 `Math.random()`，导致「重试 N 次全失败」不可确定性测试；旧报告已知，当前仍以确定位置测试绕开。
- **复杂度集中点**：`compose/cognitive/induce.ts` 475 行单函数承担预检、形心、碰撞重试、子图构造、沟通节点/边投影、父图操作组装等多项任务；`execute_operation_in_graph.ts` 357 行处理所有原子操作执行。这类文件不是错，但对新人/测试定位不友好；旧报告建议拆分/统一返回形态，值得在触碰相关功能时顺手改善。
- **规则与设计的偏差**：
  - `DEFAULT_PREFERENCE_RULES_TABLE` 默认关闭三条节点数量规则（注释与测试都明确），与设计文档「默认开启所有全局规则」「超过 150 拒绝添加」冲突；即便关闭是后来的产品决定，也应在设计文档写明。
  - `validateVirtualNodeEdgeType` 的语义是「只要边任一端是虚节点，就必须是 virtual + undirected」，但注释只说「知识虚节点只能通过无向虚边与其他节点连接」，且它只检查 `role === 'knowledge'`（引用节点不受此约束，这与「虚节点不能作为启发节点」等设计细节是否一致，需要逐条对设计；引擎测试当前更多覆盖通用不变量而非每条设计语义）。
  - 设计里的「中继节点」「知识群 Knowledge Group」「Cloud Layout」「探索/发掘/学习块」等在引擎层没有实现或没有完整实现（引擎的 `GraphKind` 有 `learningBlock`/`commonLayer`，但相关规则/遍历对它们的特殊处理有限），这是路线选择，不是缺陷，但会削弱「引擎完备」的印象。
  - 其它「设计写了但没落地」的视觉/交互语义：抽象节点正多边形（边数=等级+2）与沟通边半悬空渐隐未在 `cy_style.ts`/`visual_mapper.ts` 实现（现只有沟通节点 opacity 0.5）；虚节点本应固定 r₀，实际所有节点都按度数放大；子图展开/合拢动效、删除前确认（尤其抽象节点递归删除）也未实现。这些属于范围裁剪，但应在设计文档标注「已裁剪/未实现」。
- **批量场景的契约校验**：`applyBatches` 对批内混入错误类型操作运行时检查（好），但 `batch.operations` 中图级操作若混合多个 graph.id，批级日志归组与持久化范围推导会依赖「批按图分」的未明示假设；`toBatchesLog` 与 `commitBatchToGraphsDirect` 的 affectedGraphIds 都只看 `op.graph.id`，一旦某个 compose 产出跨图 graphLevel 批，持久化范围可能漏图（需要以当前 compose 产物核对）。
- **公开面稍大**：导出 9 种 compose、多种基础设施与全部类型；其中大量未被前端消费。对「纯粹状态迁移引擎」来说，宽出口会让内部重构空间受限（改一个未被使用的内部类型也可能算破坏公共 API）；可考虑把 Phase 3 预留的 API 标 `@experimental` 或放到子路径导出。
- **测试**：引擎 26 个测试文件、251 个测试全绿，集中在 core（apply_batches/execute/replay/reversal/derive/timestamp/validate）、rules（不变量表）、compose（认知/布局/删除）、infrastructure；测试质量整体高（真实 factory、断言失败原因、缺陷回归），但和前端一样没有覆盖率统计，且和前端一样存在「绿得安心」的盲区：
  - `internalize.test.ts` 里名为「抽象节点内化（含子图 DFS）」的用例传 `lookupGraph: () => undefined`，递归清理/子节点迁移/删除沟通节点实际没被执行；`internalize` 也没有 compose → applyBatches 集成测试。
  - `diverge.test.ts` 名为「Case A：ref→ref 拒绝」的用例构造的是两个 knowledge 节点并断言无 error，真正的 `DIVERGE_CHAIN_REFERENCE_FORBIDDEN` 分支无覆盖。
  - `adjust.test.ts` 只有 2 个正例；`orbit.test.ts`/`path.test.ts` 文件头声称测碰撞，但每个只有 2–3 个测例、碰撞/节点缺失/虚边被拒分支未覆盖；`move.test.ts` 未测碰撞 issue 与节点不存在。
  - `applyBatches` 缺「批 1 成功、批 2 失败 → 回滚」测试；`applyBatch` 成功路径丢弃偏好 issues 无测试；`reversal.test.ts` 的 roundtrip 只比节点数/边数，不比较内容/度数/cognitiveState/时间戳；`collapse` 覆盖旧条目、`expand` 缺失条目等分支未测。
  - 测试重复：`tests/search.test.ts` 与 `tests/infrastructure/search.test.ts`、`tests/pipeline.test.ts` 与 `tests/compose/pipeline.test.ts` 内容重叠；`search.test.ts` 未复用 factory；部分测试注释与实际失败原因/规则数量口径已不一致。
  - 「未被 UI 消费」的 compose 在测试上很绿却不代表真实使用路径正确（例如 induce/diverge 的旧 P-1 批内链式依赖问题历史上就是「测试有但真实 compose 未跑通」，后来才补了回归防护）。建议给「compose → applyBatches 端到端组合」增加系统矩阵测试，而不只是各自单测。

### 4.4 已定位的引擎具体缺陷/风险（代码级）

> 这些多数属于「API 边界尚未被真实 UI 压力检验」的区域——当前能触达它们的只有测试或未接入的工具；一旦认知/布局工具全量上线，以下问题会依次成为用户可见问题。

- **校验反馈被成功路径丢弃**：`applyBatch` 在 Phase 3 算出了全部 `invariantIssues`（含偏好规则的 info/warning），但非 `dryRun` 成功分支固定返回 `issues: []`（`apply_batch.ts:127-156`）。结果：节点数软/警告限制等偏好反馈在正常提交路径永远不会到达调用方，偏好规则形同虚设（与其注释/`BatchResult.validation` 语义矛盾）。
- **`applyBatches` 对逆元构造异常没有捕获**：`expand_dependency` 的 Phase 1 只检查节点存在，不检查折叠条目存在；执行层对缺失条目是 no-op，但 `createReversalForExpandDependency` 找不到旧条目会直接 `throw new Error`。单独调用 `applyBatch` 能通过（不触发逆元），`applyBatches` 默认 `recordLog=true` 时在 `onBeforeEachOperation` 中抛出且上层无 try/catch（与注释「上层回调捕获后阻断整批提交」不符）。
- **`collapse_dependency` 覆盖旧折叠条目时逆元不完整**：再次折叠同一目标会 filter 掉旧条目写入新条目，而逆元恒为 `expand_dependency`；undo 会清空折叠条目，而不是恢复原来那份 `foldedNodeIds`。测试只从空折叠状态开始，未覆盖重复折叠。
- **`add_graph` 不拒绝已存在的图 id**：图级前置只校验「必须为空图」，执行层 `next.set(op.graph.id, graph)` 直接覆盖；没有重复 id 前置/不变量，静默丢失既有整图。
- **`delete_graph` 对不存在目标「幂等通过」，但逆元仍生成 `add_graph`**：`validateGraphOperation` 在目标不存在时放行，执行层 no-op，`createGraphReversal` 却总是返回 `[{ type: 'add_graph', graph: op.graph }]`；若日志记录该操作，undo 会凭空创建一个来自 `op.graph` 骨架的图（且元数据可能不是被删图真实值）。需要区分「幂等无操作」不记日志，或让逆元查询操作前注册表。
- **引用节点的「修改穿透」不完整**：`execute_operation_in_graph` 只处理「被更新节点本身是 reference 且 `sourceGraphId === graph.id`」时同步源节点 label；更新源知识节点不会同步本图内指向它的 reference 节点；跨图 reference 也不穿透；与 `ReferenceNodeData` 声称的「C++ 引用语义、修改同时作用于源节点」不符。另有隐藏时间戳代价：穿透会改源节点 `updatedAt`，但 update_node 逆元只快照被更新节点，undo 无法恢复源节点的原 `updatedAt`。
- **`internalize` 递归/迁移不完整（高风险）**：只清理/收集**直接子图**，不清理更深层子图；而 `findNodeInGraphOrChildGraphs` 却无限深度递归，两个口径不一致；迁移节点展开 `{...item.node, graphId: commonLayer.id}` 时**保留 `childGraphId`**，跨树 commonLayer 下会触发 `CROSS_TREE_REFERENCE_FORBIDDEN` 导致整批被拒（同树时旧子图 `ownerNodeId`/`parentGraphId` 也悬空），且子图内知识节点被复制到 commonLayer 却未从原子图删除，造成跨图同 id 重复。`while(true)` 半径递增无重试上限（理论上无终止证明）。
- **`induce` 的输入对齐假设**：`allEdges` 与 `parentGraph` 来自不同参数，若 `allEdges` 含指向不存在节点的边，`commNodeMap.get(neighborId)!` 会写入 `undefined` 端点（靠 Phase 3 悬空边兜底）；重复 `nodeIds` 走到 `INDUCE_TARGET_NOT_FOUND`（错误码误导）；多条不同 kind/direction 边连同一邻居时重边检测不报，但抽象节点只取 `firstEdge` 的类型。
- **同批内顺序依赖是外部调用者的陷阱**：`applyBatch` 的 Phase 1 始终以**原始图快照**校验每个操作；同批 `add_node x` + `update_node x` 会因原图无 x 而失败。compose 层通过拆批规避（`induce` 注释专门解释），但这应当写进公共 API 契约或由批校验改为按「运行中图」校验。
- **度数/字段一致性的不变量空白**：`update_edge` 可改 source/target 却不调整任何节点的 degree；`update_node` 可任意改 degree；没有规则校验 `degree = 实际关联边数`、`node.graphId === graph.id`/`edge.graphId === graph.id`、`ownerNodeId` 存在且与 `childGraphId` 对应、`childGraphId` 成环（`deriveAbstractionLevel` 读时抛错，`deleteAbstractNode`/`internalize` 递归无环检测可能栈溢出）。
- **`validateVirtualNodeNeighborCount` 判定与文案不一致**：文案说「只能通过无向虚边连接一个虚节点」，实际 `countVirtualNeighbors` 统计任意 kind/direction 的边指向虚邻居；同时它被归类为偏好规则却发出 `error` 且可被偏好表关闭，与「偏好 = UX 阈值」的定义有张力。
- **搜索路径回溯无环保护**：`searchNodes` 的 `buildGraphPath` 沿 `parentGraphId` 回溯没有 `visited`（对比 `registry_tree_index.ts` 有环检测），对损坏数据/恶意 `lookupGraph` 会死循环；且每个命中都重算一次路径。`SearchPanel` 当前没用它，问题暂被隐藏。
- **跨图引用删除/内化的可达性风险（待确认）**：`executeDeleteNode` 只级联删除**同图**指向被删节点的 reference；删除同树其他图里仍有启发节点指向的知识节点时，`applyBatches` 的 `validateRegistry` 会以跨树/不可解析引用整批拒绝。前端是否额外构造清理批次未核实——若没有，diverge 产生的启发节点会让源节点几乎无法删除，这是需要尽早验证的产品级路径。
- **类型安全与文档漂移**：`ValidationIssue.code`、规则表、`PreferenceRulesTable` 都是裸 `string`（拼错不报，表允许任意多余 key）；`PreferenceRulesTable` 未从 `index.ts` 导出却被 `BatchOptions` 引用；几个 execute/validate/reversal 的 switch 无 `default` 穷尽检查（非法 type 时返回 undefined 但仍声称返回 `GraphData`/`ValidationResult`）；`preferences.ts` 文件头写「默认全开」但默认表 3/4 关闭、旧文档说 7 条规则实际 4 条；`index.ts` 头注释、`collision.ts`/`placement.ts` 文件头（声称可从包入口导入实际未导出）、示例代码用 `registry`/旧 `applyBatch` 签名、`operation_executor`/`CognitiveView` 旧名等，显示引擎的注释/契约也需要一次当前化清理。
- **性能**：`collectDependencyNodeIds` 每弹出节点全扫一次 edges（最坏 O(V·E)，折叠预览/执行路径）；`validateVirtualNodeNeighborCount` 每虚节点重扫全边（O(Vv·E)）；级联删除引用节点逐节点扫边（O(k·E)）；`deriveAbstractionLevel` 无 memo，共享子图 DAG 上可重复递归；`applyBatches` 每次提交全量跑 `validateRegistry`（文档/测试明确为有意 trade-off：未触碰的坏图也要拒绝写入，但图集变大后是规模成本）。
- **错误通道不统一**：引擎校验统一走 `ValidationIssue`，但逆元构造抛裸 `Error`（且 `applyBatches` 不捕获），调用方需要 try/catch 才能避免异常逃逸到 UI；`deleteGraphTree` compose 的「调用方须传 recordLog:false」只是注释义务，引擎层无参数可强制。
- **`diverge` 的预览/提交不一致**：Case A 不预检重复边/自环，compose 返回 `issues: []` 但提交被 Phase 3 拒；`findScatterPosition` 硬编码 `new Map()` 作为半径覆写，忽略图中已有半径；`orbit`/`path` 只校验边类型不校验端点是否在 `allNodes`。这些都属 compose 预检缺口。

### 4.5 compose 返回形态与范围

- 认知 compose 三个返回 `{ batches, issues }`，`diverge` 额外返回 `drafts`；arrangement 返回旧 `ComposeResult{ operations, drafts, issues }`。接口未统一（历史诊断 P-2）；前端为布局路径额外做 `splitOperationsIntoBatches`。在无 UI 消费者时这看似无伤，但会直接增加接入布局工具时的心智成本。
- 删除类 compose 接收 `GraphRegistry`，认知类接收 `lookupGraph + graphIds + parentGraph`——风格不一致（文件注释自认「暂不统一」），未来新 compose 的作者需要先读 9 个函数才知道该模仿哪种。

---

## 五、Runtime 状态层与持久化细评

### 5.1 做对了什么

- **GraphStore 的四入口 + 串行队列**：`loadGraphToView` / `commitBatchToGraphs` / `undo` / `redo` 都是「薄包装入队 + `*Direct` 业务体」；`serial_queue.ts` 用数组 + 出队循环（注释说明为什么不用 Promise 链），`finally` 复位 `isDraining`，任务 reject 不阻断后续任务；测试用 deferred gate 构造了真实并发交错，证明两次提交不丢更新。这个设计解决了前端异步 I/O 与「读 registry → 算新值 → 写回」的经典 lost update 问题。
- **落盘先行 + 引用替换**：写图时先 `commitGraphs({ upserts, deletes })`，失败置 `storageError` 并直接返回，绝不先改内存；成功才替换 `graphRegistry` 引用，天然触发 `graphView`/投影更新；`storageError` 与 `lastValidationResult` 分通道（测试用 sentinel 证明写失败不污染 lastValidationResult）。
- **持久化分层干净**：
  - `medium/` 只搬字符串、只翻译错误为 reason（`quota-exceeded / unavailable / unknown`），不解析内容；
  - `categories/` 管单一类别（图数据、视图状态、UI 状态），读写结果用判别联合表达缺失/损坏/不可用；
  - `coordination/` 管跨类别原子提交与信封导入导出；
  - `index.ts` 纯桶入口，ESLint 规则强制入口收口，`storage_boundary.test.ts` 扫描源码禁止介质字面量泄漏。
- **读取/写入分类合理**：图数据走 IndexedDB 单事务，损坏走开发者通道；localStorage 视图/UI 状态损坏时从宽读缺省（有明确理由），写入失败归 reason；「枚举失败」不冒充「没有数据」——`registerAllGraphs` 在 `listGraphIds` 不可用时报告而不把用户当新人。
- **用例层边界明显用心**：`useLifecycle` 的启动顺序（注册 → 校验 → 恢复/兜底 → 切图）写得很清楚；`ensureWorkspaceRoot` 取名避让、通过 store 四入口建图；`useNavigation` 重命名走 `update_graph` 并处理 `updatedAt` 逆元恢复；`deleteGraphTree` 整树单批事务；`import_graphs.ts` 的预检/TOCTOU/后置条件是全项目质量最高的文件之一（无副作用预检、队列内重跑、写后值等价比较以关闭「写成功但回读失败」分叉、异常统一收口）。
- **语义门槛**：每个写入路径的语义 gate 集中于 `semantic_gate.ts`；文件头的豁免清单很有审计价值，且说明了为什么这些路径不调用语义规则（而非忘记调）。

### 5.2 具体问题与风险

- **若干用例忽略提交结果（确认的代码缺口）**：
  - `createRootGraph` 在 `commitBatchToGraphs` 返回失败（落盘失败或 base 守卫）时仍返回新 `graph.id`；`NavigationPanel` 随后会清空输入并 emit 切图，试图切到不存在的图。
  - `deleteGraphTree` 同样不检查提交结果，失败后仍会执行 `clearLastActiveRootId()`（如果之前活跃的是该根图），导致下次启动丢失视图指针；且「当前根图不可删」检查在入队前，存在与排队 `loadGraphToView` 交错的 TOCTOU。
  - `ensureWorkspaceRoot` 不检查提交结果；若启动时 `listGraphIds` 返回 `unavailable`，`registerAllGraphs` 静默提前返回（`Promise<void>` 无法让调用方知道失败），`restoreLastActiveRootId` 因注册表为空会**清掉** lastActiveRootId——一次临时的 IndexedDB 不可用可能永久丢掉「上次视图」记忆（虽然图数据还在）。
- **响应式契约与原地注册表变更的冲突**：`registerAllGraphs`/`importGraphTree` 对 `graphRegistry` 原地 `Map.set`，不替换 Map 引用；`shallowReactive` 不会因 Map 内容变更触发，`graphView` getter 与 `graph_view_projection` 的 watch 可能无法感知「导入覆盖当前图」等更新，画布继续投影旧对象。本次仅作静态推断、未在浏览器实测，但从 Vue 响应式语义看风险成立。
- **`loadGraphToView` 的成功语义含混**：`loadGraph` 成功后即设 `graphViewId` 并返回 `true`，即使该图不在 registry、`graphView` getter 仍返回 `null`；测试固化了「loaded === true 且 graphView === null」。对调用方「切图成功」的直觉是误导，也让半成功状态难以捕获。
- **信封导入不是全量补偿事务**：写库 → 重注册 → 值复核 → base 复核；若后置条件 2/3 失败会返回 `storage-failed`，但信封数据已写入 IndexedDB（测试注释明说「导入图确已写库」）。用户看到失败却库已变；没有回滚/重试/提示补偿路径。
- **undo/redo 边界**：`buildBatchesFromLogItems` 跳过解析失败的 item；若全部失败，`applyLogEntry` 仍推进 cursor 并返回成功（「撤销成功但图没变」）。另：日志以 `entries` 数组 + cursor 记录，`parentIndex` 构成树但未提供时间跳跃/侧栏；`redoStack` 只有索引数组（线性）；整棵日志在内存中无上限、含全图快照，长会话内存增长；切根图会重置日志（符合「日志生命周期跟随根图谱」但用户可能预期可回看）。
- **I/O 放大**：
  - `listRootGraphIds`（先 list 全部 id 再逐个反序列化找 `kind === 'root'`）与 `listRootGraphInfos`（再逐个反序列化拿标题）造成两轮全库 N+1 读取；`SearchPanel` 也只搜当前图。
  - 导出会先加载全部图 id 再筛目标树；一张无关图损坏会让导出整体失败。
  - 重命名根图提交的是全量图对象（`{...target, title}`）。
- **错误归因边界**：`validateEnvelopeSafely` 的 try/catch 把 `validateRegistry` 的所有异常归为 `invalid-envelope`；若异常来自内存中既有坏图，会把系统损坏误报成用户文件问题。`storageError` 的 reason 类型复用 `WriteFailureReason`，导出读取失败也复用该通道（读失败/写失败语义混用）。
- **异步校验结果清理的竞态**：`clearValidationResult()` 不入串行队列、直接写 `lastValidationResult = null`，而 `commitBatchToGraphs` 内的校验结果写入在队列任务中同步发生；极端交错下可能清掉刚落地的失败提示，或旧失败覆盖新清除。
- **持久化层文档缺口**：`categories/ui_state.ts` 未列入根 AGENTS 的持久化层目录树；`graph/utils/AGENTS.md` 的文件清单过期（未列出 `graph_registry.ts`，把 `collectDescendantIds` 当成文件名而非 `graph_tree.ts`）；`use-case/AGENTS.md` 单例清单漏了 `useLifecycle`。
- **测试缺口（Runtime/持久化）**：
  - `local_storage.ts` 没有专属单元测试（`classifyWriteError` 的旧 code 22/1014、SecurityError 未直接测）；
  - `createRootGraph` / `deleteGraphTree` / `ensureWorkspaceRoot` 的提交失败分支未测；
  - 并发只覆盖了「提交 vs 提交」「导入 vs 提交」，没覆盖「切图 vs 删除」「undo/redo vs 连续提交」「两个 createRootGraph 同时过 gate」；
  - 组件、UI 与存储错误的清空/展示路径无组件测试；
  - 多数用例未重置 localStorage（跨用例可能残留 lastActiveRootId）。
- **跨标签页并发**：本地优先单机设计下，多标签页同时编辑没有 `BroadcastChannel`/版本冲突检测，最后写入者覆盖；IndexedDB 原子性只保证单事务，不保证多窗口内存视图一致。当前无提示、无锁；这是本地优先路线迟早要面对的体验问题（至少应检测并提示「其他标签页已修改」）。
- **数据寿命与迁移**：AGENTS 明说「不写数据兼容与版本迁移」，早期这是保持简洁的正确取舍；一旦上真实用户，schema 变化 + 无迁移 + IndexedDB 单机数据 = 用户资产风险。导入导出信封只有 `format: 1` 校验、无版本演进策略，应尽快确定「何时开始写迁移/版本号」。

---

## 六、输入层、工具系统与渲染层细评

### 6.1 强项

- **输入层是「五维事件模型 + 唯一捕获者」，实现与类型同样认真**：
  - 条件侧（设备/形态/按键/命中种类/修饰键，后两者通配）与观测侧（渲染/模型坐标、成对命中、滚动量、按键与修饰键）彻底分家；`completePattern` 在补全条件时保证「键盘事件的修饰键排除正在按下的修饰键自身」；`hitsEqual` 单点实现；`PointerMoveEventPattern` 没有命中维度（类型层面禁止按命中分流移动）。
  - 捕获者用 `event.buttons` 位掩码差分维护按键在位，不指望和弦时第二个 `pointerdown`；处理了 8px 单击阈值、按下/释放配对、画布外按下后拖入（只采纳掩码不补按）、三种中止源、控件内按键让给输入框/按钮/contenteditable、`passive: false` 滚轮、非滚轮事件 delta 归零；这些是有大量真实 bug 经验才会想到的细节。`event_capturer.test.ts` 约 40 个用例覆盖到这些边界，值得称赞。
  - 坐标哲学清晰：只有两种称呼（渲染坐标、模型坐标）；模型坐标不在输入状态里存储（相机变了会过期），在采样当刻换算一次供本帧全部分派复用；画布与视口等大的约束写在 `frontend/src/AGENTS.md`，反馈 UI 直接用渲染坐标做 fixed 定位。
  - 平移期间跳过命中测试（`shouldResolveHit`）是「结果等价」的优化（`Δpan = Δcursor` 时指针下模型坐标不变），并真实降低了命中测试成本（诊断报告：-86%）；中键平移有独立无条件出口，不参与绑定冲突。
- **工具系统中的好设计**：
  - 工具是闭包，状态用 ref/let 明确区分并有注释；`activate/deactivate/subTool` 契约简单；绑定表按子工具分组，切换子工具只改派生值不重建表；`toggleTool` 让按钮与快捷键共用同一条「已激活则取消」语义。
  - 每工具独立选中集（能力预留）、预览纯函数、通知字段自包含；`add_edge` 的创建后保留起点可连续连边、`add_node` 的占位 `events: 'no'` 防污染命中、`move_node` 拾取后跟手与失败回弹、`delete` 悬停即时高亮再单击删除，这些交互决策都体现了低摩擦原则。
  - mediator 的 `assertBindingConflicts` 在装配完成后一次检查全量冲突（表内、表间、全局）；`overlaps` 的维度正交实现是比「双向 matches」更严谨的做法；全局绑定表首注定稿保证 HMR 幂等；`activeBindings` 双来源（global + tool）让「画布级全局操作」与「工具语义」不互相污染。
- **渲染层封装与视觉系统**：
  - `useRenderer` 不持有 GraphData 引用，`RendererAPI` 不暴露裸 cy；`syncFromGraphData` 只做最终投影；`mapper-utils` 拷贝 position（防止预览写穿 store）、折叠过滤、样式映射、高亮；`cy_popper` 锚定句柄带 `update/destroy`，未挂载时 no-op。
  - 声明式样式系统（`declareStyles`）解决了「多个工具/多个视觉状态共享 Cytoscape 元素样式」的常见混乱：owner 覆盖顺序、完整集合替换（不会残留旧增量）、空映射撤销、按属性类型插值、sync 后重放、退出成对声明。视觉值集中在 `effect_definitions.ts`，工具不写样式属性名或 class 名，这条纪律执行得相当好。
  - 动效：`motion_playback` 帧率无关插值、`retarget` 支持拖拽跟手、`cancel` 后不回调、尊重 `prefers-reduced-motion`；`viewport` 缩放缓动可逆（不会跳过 100%）；反馈 UI 的「保持 → 淡出 → 清空」、单槽覆盖重置计时、先 reflow 再启用 transition 保证过渡生效、提前淡出的 pointer feedback 不复查、canvas feedback 按模型坐标锚定并随视口重投影——都是跑过真实交互才会做的细节。
  - `hint_badge` 按作用域重建、缓存观测、同坐标跳过写入、用 transform 定位不触发布局；`feedback` 同理（固定 left/top 为 0，只写 transform），是对性能友好的浮层实现。
  - 渲染硬件提示（检测非独显合成 + 忽略/不再显示持久化）体现对真实用户环境的照顾；点阵背景用 `cytoscape-canvas` 垫层、不指针穿透；字体打包与 mono 栈的字体回落（拉丁 monospace + 中文思源）都有意设计。
- **测试**：`useRenderer.test.ts` 对声明系统的复杂语义（「元素先声明后出现」「跨 owner 撤销带 motion」「补间存活不重放」等）逐条验证；`event_capturer.test.ts`、`mediator.test.ts`（351 行）、`global_bindings_of_canvas.test.ts`、`binding_dispatcher.test.ts`、`preview`/`feedback`/`viewport` 测试都很扎实；没有 `import { test } from 'vitest'` 违规，测试标题是行为句。

### 6.2 具体问题与风险

- **「最后一根线没接」类**：
  - `recomputeHit` 从未被调用（`input_wiring` 不接、`Graph.vue` 不触发）：图同步/切图/删点后指针不动时 `inputState.hit` 可能仍是旧元素，进而影响条件匹配（悬停高亮、点击分支）；许多 handler 有 `find` 判空兜底，所以表现为「提示/光标与真实元素不符」或「点空白却走 node 分支后静默失败」，而不是崩溃。`capturePointer` 同样零调用，拖拽掉出浏览器外时缺少指针捕获保障。
  - `default_tool` 的 `focusedElementId` 也可能指向已删除节点（与上同源）。
- **交互语义与设计/直觉冲突**：
  - Esc / 右键优先级：设计是「通知面板 → 预览 → 工具」，实现是全局表无条件 `mediator.deactivate()`；move/add_edge 在「已拾取/已选起点」时按 Esc 直接退出工具而非取消当前手势；通知面板可见时 Esc 也不先关通知面板。
  - 事件捕获竞态：capturer 的 `keydown` 挂 `window` 捕获阶段，浮空窗的 Esc 处理挂 `document` 捕获阶段（window 先于 document），当焦点不在表单控件时，Esc 可能先触发全局 `deactivate` 又走浮空窗 `cancel`（双重语义）；焦点在 textarea 时被控件守卫挡住，所以是条件触发的边界 bug。
  - `Graph.vue` 通知面板统一渲染「取消」按钮并调 `onCancel`，但 `add_node`/`add_edge`/`fold` 的 `onCancel` 只是清消息——碰撞/校验错误提示下显示「取消」会让人误以为能取消刚才的操作。
  - `add_edge` 的碰撞判定用空 `nodeRadiusOverrides`，与 `add_node`/`move_node` 的半径覆盖表不一致；`selectEndpoint` 在碰撞/非法时静默返回，无反馈（与 `gateEdgeAddition` 有 notification 的路径不一致）。
  - `add_node` 在草稿打开时点画布空白会无条件重置草稿（新 id、清空 label/位置），用户输入可能被覆盖；碰撞时占位仍停在碰撞位，需移动指针才刷新（需实测确认可达性）。
  - `hint_badge` 目前唯一生产者是 move 工具一个 `hint: { glyph: '?' }` 的 `left press` 绑定，且 `hitKind` 缺省为 `*`，导致 `?` 在移动工具下空白处也常驻；`tone: 'invalid'` 从未使用；提示机制尚未真正发挥「当前能做什么」的作用（P3 步 20 待设计）。
  - `add_edge` 的 `SIZE_OWNER` 视觉声明在 deactivate/clearHoverPreview 时未清空，残留声明会继续参与每次 `computeEffectiveStyles` 与后续 sync 重放；`deactivate` 若 hoverTargetId 已 null 可能不补 sync 清理。
  - `mediator.activate` 会无条件 `useFloatingWindow().close()`（进而清校验结果），但 `deactivate`（Esc/右键）不关浮空窗，行为不对称；`GraphModeSelector` 切换模式时又手动 deactivate，说明「工具切换」与「浮空窗/校验状态」的关系还没有单一法则。
- **性能热点（基于代码路径的推断，未实测）**：
  - `syncFromGraphData` 每次 `pointermove`（移动节点、添加节点预览、加边 hover 预览）都会执行 `mapGraphDataToCyElements`（O(V+E)）+ `cy.json({ elements })` + **`cy.resize()`** + 样式重放；`cy.resize()` 每帧强制布局/重排是最可疑的成本，叠加 nodes/edges 数量后容易在大图拖拽时卡顿。`previewAddNode` 每次移动还 `generateNodeId()` 出新临时 id，造成 Cytoscape 元素 churn；`add_node`/`add_edge` 每次移动/悬停都 `structuredClone` 全图 + `applyBatch`（`move_node` 已优化为只 clone 一次，是正例）。
  - 样式声明每帧全量重算：`declare_move_visuals` 每次调用两次 `declareStyles`，每次 `computeEffectiveStyles` 遍历所有 owner×targets 并排序；`applyHoverPreview` 每次悬停都再跑一遍整图尺寸映射。
  - `preview_*` 三处直接 `new Date().toISOString()`，每次移动/悬停取当前时间，与「时间戳由调用方给定、预览不该产生时间副作用」的纯度原则冲突；至少应固定占位时间戳或由调用方传。
- **生命周期/资源清理漏洞（静态推断）**：
  - `mediator` 单例的 `hintBadge` 没有在视图卸载/mediator 重建时 dispose；`useRenderer.mount()` 无「已挂载」守卫，HMR/重挂载可能叠加 cy 与监听；`destroy()` 清空 `activeDeclarationAnimations` 不逐个 `stop()`。
  - `mediator.setGlobalBindings` 首注定稿依赖「模块单例永不重建」的隐式假设；HMR 下旧表可能被保留。
  - 通知/反馈/hint 缺少 `aria-live`/`role=alert`；`cy.animate` 300ms 与 viewport 缩放缓动不响应 `prefers-reduced-motion`，CSS 过渡多数也不降级。
- **工具文件偏大且模板重复**：`add_edge.ts` 404 行、`move_node.ts` 372 行、`default_tool.ts` 299 行，交互语义 + 预览 + 视觉 + 动画 + 通知文案 + 反馈混在一个闭包；每工具手写 `isActive` + `activate/deactivate/subTool` + 单例工厂样板；错误/通知文案分散。这不妨碍正确性，但增加一致性与测试成本；可提炼 tool factory/通知工厂，并让单工具文件回到「一个世界一个职责」。
- **死代码/未落地能力与文档超前**：`selection.ts`、`box_selection.ts` 零消费者且渲染层无对应原语；`feature-tools/AGENTS.md` 描述框选与独立 `bindings.ts` 为既定约定，实际代码未满足——文档需要么补实现要么标注「规划中」。`types.ts` 依赖具体工具 `DraftNode` 形成类型环（仅 import type，可接受但应清理）。`ToolId = string` 开放集合降低了拼写错误可见性（`activate` 静默回退 default，不报错）。
- **测试缺口**：`deconstruct.ts`（唯一认知工具）无测试；`preview_add_edge` 的临时端点改写/growth 断言待核；`toggle_tool`、`feedback_core`、`cy_style`、`class_mapper`、`visual_mapper`、`fold_filter`、`ui/toolbar/*.vue` 无直接测试；无组件测试/E2E/可视化回归；`useRenderer` 等私有 cytoscape 类型用 `as unknown as`（可接受的技术债）。
- **文档细节误差**：`Graph.vue` 的注释说切图会「清空其选中集」，实际只 deactivate（选中集能力仍死）；`Toolbar.vue` 注释把 blur 行为写在 `activateTool` 里，实际 blur 在子组件；`AGENTS.md` 的 `new Date()` 落点引用已不存在的 `preview_engine.ts`；`cursor-deconstruct` 实际等同 `crosshair`，几乎无差异化。

---

## 七、界面与使用体验（感性角度）

### 7.1 一眼能感受到的品质

- **界面骨架克制、干净**：全屏画布 + 底部居中胶囊工具栏（模式组 + 固定组）+ 左上角可拖拽导航卡片 + 浮空窗 + 错误/通知面板；没有侧栏、没有仪表盘、没有大块设置页，符合「低认知负担、高空间沉浸感、图谱主要、基本不分栏」的总体指导。
- **有意图的视觉语言**：
  - 轻量白色胶囊按钮、圆角、细边框、蓝色 hover/active、按下位移 1px；快捷键提示使用 `kbd` 小徽标；图标按钮悬停整条工具栏时才浮现键位，既保留发现性又不常驻噪音。
  - 节点/边语义通过色彩与线型表达：实节点暖灰底+石色边框、虚节点橙色虚线/浅色、沟通节点半透明、折叠依赖紫色双线、候选/悬停蓝色描边、警示/删除红色描边、标签悬停聚焦（非焦点标签低透明度）；但设计中的抽象节点正多边形、虚节点固定 r₀、沟通边半悬空渐隐与子图展开动效尚未落地。
  - 浮空窗的「拼接式」形态（左侧三角指向对象 + 竖排彩色标题卡 + 白底输入区 + 帮助徽标）有辨识度，且只做透明度过渡避免锚定漂移；「Saved / Canceled」用锚定画布反馈上浮出现，轻量不打断。
  - 字体打包了思源黑体可变字重（250–900）并覆盖基本汉字区，`font-mono` 显式回落到思源，避免中文等宽场景掉到宋体——这是一个很细的中文排版用心。
  - 导航卡片可拖动、磁吸、闲置自动淡化、展开方向随视口自适应、展开面板带滑动过渡；这些让一个功能密度不低的导航控件显得不侵入。
  - 渲染硬件提示的文案克制（「注意：当前画布可能由非独显进行渲染……」），只给「忽略/不再显示」、不给跳平台设置的链接（避免耦合具体平台）；错误提示合并到同一红色面板并支持点外关闭。
- **动效整体偏「快、跟手」**：90ms 级别的视觉状态过渡、160ms 尺寸/聚焦过渡、100ms 浮空窗淡入淡出、缩放指数缓动、拾取/回弹补间、加边生长动画、删除 hover 高亮——没有花哨的弹跳/大位移，符合工具型产品性格。`prefers-reduced-motion` 在动画播放器里降级，方向正确（但覆盖不全）。
- **键盘与鼠标混用有考虑**：数字键切模式工具、D/E 切固定工具、Ctrl+Z/Ctrl+Y、Esc/右键退出、浮空窗 Enter/Ctrl+Enter/Esc、搜索面板 Ctrl/Cmd+K 与 Enter 选首条、输入法合成守卫、控件内按键不上抛、按钮用完 blur 避免 Space/Enter 二次触发——这些细节能明显减少「像网页而不是工具」的违和感。

### 7.2 但真实打开会遇到的体验落差

- **第一次进入的「三无」**：无引导、无示例数据（要自己在控制台调 `window.bootstrapDevTools()`，而且生产环境未隔离）、无「下一步做什么」的提示。新用户看到的是一张空白画布 + 底部一排无文字图标 + 左上角「新图谱」导航卡；工具栏只有 `title` 悬浮提示，没有常驻说明；模式/虚边/有向无向的图标语义需要猜。
- **发现性与可学习性弱**：
  - 没有设计里的默认指针按钮（点回默认工具只能 Esc/右键）；没有模式切换入口（Cognition/Arrangement 的 UI 成了孤岛）；折叠工具被刻意隐藏；解构等认知操作没有入口。
  - 数字键 1–6 按按钮位置绑定（不是按功能），用户需要记住顺序；D/E 快捷键只显示在悬浮 tooltip 里，且 `toggleTool` 再次点击会取消激活（可发现但提示不足）。
  - 几乎所有工具按钮都没有 `aria-label`/`aria-pressed`，只有 `title`；屏幕阅读器、键盘 Tab 导航、focus-visible 样式（多处 `outline-none`）都薄弱。这不是「以后再说」的小事——它是「低摩擦」原则的另一半。
  - 非前置依赖的操作（比如添加有向实边、移动）需要 2 步以上操作，但状态提示（`hint_badge` 只有一个不准确的 `?`）和中途反馈不足；加边碰撞可能静默失败；添加节点草稿时点空白会覆盖输入。
  - 设计中的 `Q 键匹配操作`、`Tab 切模式`、`Ctrl+\` 聚焦工具栏`、`Enter 确认预览`、`Roll` 切工具、`F1-F...` Overlay 视图都未实现；当前输入体验更像「早期画布编辑器」而非设计文档描绘的「高效心流工具」。
- **错误与反馈的「用户语言」不足**：
  - 错误面板直接把 `ValidationIssue.message` 渲染出来（且 `Graph.vue` 注释 TODO 自认「错误消息需要统一」）；`storageErrorMessage` 与校验错误共用面板但来源不同；工具通知里碰撞/校验错误配「取消」按钮，语义不准确。
  - 没有成功提示的统一体系（Saved/Canceled 走了新 feedback，其他成功动作无 feedback）；没有空状态/加载状态（启动时若干 async 步骤无骨架/提示，失败时可能全空）。
  - 失败恢复路径有限：导入失败不会回滚；存储写失败只清错误状态，没有重试/导出备份引导；`baseValidationResult` 失败后应用进入只读，但用户界面是否能解释「为什么不能改」取决于错误面板（有，但文案技术化）。
- **浮空窗的「顺滑」也伴随摩擦**：
  - 点窗外左键是「保存」，与多数产品「点外=关闭/取消」的直觉相反；「?」帮助只列 Enter/Esc/右键/Ctrl+Enter，没有解释「点外保存」。编辑已有元素时没有可见的确认/取消按钮（设计 08 的两个圆形按钮未做），只能靠记忆键位。
  - 窗开着时直接点击另一个节点，会出现「先保存旧窗、再打开新窗」的组合行为（设计上可能是想要的高效）；但「保存失败时保留浮窗 + 同时新开窗」的竞态在真实点击下值得实测。
  - 标签编辑没有可见的长度提示/计数器，超长直接写入；空标签校验失败后的错误显示在顶部通知面板，视线需要从浮窗跳到画面上方；摘要/笔记链接不可见也不可编辑（数据字段仍在）。
  - 保存成功反馈是英文 `Saved` / `Canceled`（其余 UI 为中文），且只有浮空窗走反馈；加节点、加边、移动、删除成功没有统一成功反馈——删除只靠 Ctrl+Z 补救。
- **鼠标用户无法撤销/重做**：Ctrl+Z / Ctrl+Y 是全局绑定，但工具栏、导航卡、任何面板都没有「撤销/重做」按钮；设计原则写明「某种操作结果必须可以通过鼠标点击或移动达到」，这一条目前被违反（且对触屏用户同样不可达）。
- **导航卡与面板的可达性/细节**：
  - 根图列表的行内操作（铅笔/删除）默认 `opacity: 0`，只在 `li:hover` 时显示，纯键盘 Tab 聚焦不会出现（缺 `:focus-within`），键盘用户看不到操作按钮；搜索面板只支持 Enter 取第一条，无上下键选择；结果列表没有 listbox 语义；导入/导出弹窗有 `role=dialog`/`aria-modal` 但没有焦点陷阱。
  - `useOverflowDetection` 只在挂载与路径变化时测溢出，窗口 resize / 字体加载后截断状态可能过期；`useAutoFade` 的定时器没有 `onScopeDispose` 清理（当前导航卡常驻、影响小，但契约不完整）；`NavigationPanel.vue` 650 行同时承担列表、重命名状态机、删除确认、新建、导入导出编排与错误映射，`GraphImportDialog.vue` 454 行，`GraphFloatingWindow.vue` 519 行——最高风险的交互逻辑恰好集中在最大的组件里且无组件测试。
  - 导航卡在左上默认位置 `{x:64,y:16}`、边缘吸附阈值 32px，不贴边时会浮在画布上遮挡内容；窗口尺寸自适应只有面板上下翻转与 `min(280px,30vw)` 路径宽度，其余尺寸为固定 px。
  - 设计文档中的默认模式左键拖拽平移（`关于交互设计的一些想法.md`：「默认模式左键平移依然有效」）当前未实现（只中键平移）；默认指针工具按钮、模式切换、经验聚焦等 06 设计的入口都还没有，用户很难发现「当前处于什么模式/能做什么」。
- **移动端/触屏是明确的黑洞**：
  - `index.html` 的 viewport 使用非标准 `initial-scale=0.9`；无 `@media` 断点（仅一处 `prefers-reduced-motion`）、无 `safe-area`、无手势库；触控目标普遍小于 44px（Dock 图标 26px、工具栏 36px）；核心交互依赖中键、滚轮、右键、hover，输入层注释自认单指针模型。以当前代码，手机上基本无法完成基本编辑。
  - `phone_dev.sh` 只是 WSL 下 adb 端口转发的联调脚本，不代表移动端体验；如果近期不打算支持移动端，应把设计文档的「为移动端留路」标注为长期目标，否则会给人错误预期。
- **视觉/代码层的一致性毛刺**：
  - Tailwind v4 原子类与大量手写 CSS（`Graph.vue`、`GraphFloatingWindow.vue`、`navigation-card/*`、`ui-components.css`）并存；实际除工具栏等少数组件外，导航卡片/导航面板/搜索/弹窗/通知几乎全是手写 scoped CSS + 硬编码 hex（#e2e8f0/#94a3b8/#3b82f6 等在 6+ 文件重复，`ui-components.css` 里的 `.btn-primary` 还没有使用者）；没有统一设计 token 层，换主题/暗色需要逐文件改。`prefers-reduced-motion` 只覆盖浮窗与 `motion_playback`，`cy.animate`、viewport 缓动、导航/工具栏过渡都不降级。
  - 注释与文案混用中英文（`Saved`/`Canceled` 与中文界面、孤儿 `GraphModeSelector` 全英文；设计术语 Cognition/Arrangement 与中文能力）；无 i18n 框架，所有文案硬编码中文；存在个别错别字与「eslint 红」的命名规则冲突（`Graph.vue`/`Dock.vue`/`Toolbar.vue` 不符合 `vue/multi-word-component-names`，导致 `eslint .` 永远 4 errors）。
  - 字体 14MB 的资源成本对首屏（尤其移动网络）偏重；无子集化/woff2 按需策略说明。
  - 无 dark mode / 高对比模式；焦点环被多处 `outline-none` 去掉，仅有 Dock 明确写 `focus-visible` 环；`title` 之外几乎没有 `aria-label`，画布对读屏无可访问替代；状态提示/反馈/通知无 `aria-live`。
- **感性总结**：这套 UI 的「美术指导与交互品味」是好的——它有一种克制、干净、略带实验工具的质感，细节处的微交互（浮空窗窗外点击保存、导航卡自动淡化、反馈上浮）会让人喜欢；但「可用性」和「可理解性」还停留在早期内部工具阶段：第一次使用很难自己学会，核心操作看不到，错误发生后路径不完整。对一个要做「学习工具」的产品，**onboarding 与可发现性不是装饰，而是产品本身**：学习工具的用户如果连怎么开始都要猜，就很难信任它来承载自己的学习。

---

## 八、工程实践、过程质量与仓库卫生

### 8.1 亮点

- **文档驱动的开发流程完整成型**：
  - 根 `AGENTS.md`（414 行）+ 14 个目录级 `AGENTS.md` + 三份术语表（设计/开发/项目）+ `FOR-AGENTS/`（架构图详细规则 412 行、注释资料 418 行）构成分层知识库；
  - `docs/开发文档/日常开发文档/` 的「总纲 + 步骤 + 发现 + 提示词 + 参考」三件套记录了每一步的动机、约束、交付 commit；P3 总纲明确标注 ✅/⏳/🔍；
  - 定期审查报告（ETC 架构评审、GE 待处理问题、compose 诊断、架构图双向审查、中键拖拽跟手性诊断）有真实方法论、证据、复验命令与「不确定事项」；这不是形式化文档，而是能改变代码的审查；
  - 三个校验脚本：架构路径存在性（59 路径，通过）、术语表标识符存活（227 标识符，通过）、架构图排版（当前 4 行失败）。
- **测试体量与聚焦度在个人项目中非常突出**：
  - 83 个测试文件、828 个测试全部通过（引擎 26 文件/251 测试，前端 57 文件/577 测试），耗时 ~1.8s + ~4.5s，适合频繁回归；
  - 测试类型覆盖单元、集成/回归（`frontend/tests/integration.test.ts`、`import_round_trip.test.ts`）、源码边界扫描（`storage_boundary.test.ts`）、真实介质（`fake-indexeddb` 而非全 mock）、并发门控（deferred gate）、不变量表、缺陷回归；
  - 测试风格有约定并被执行：文件头写覆盖范围与规则，`test()` 而非 `it()`（ESLint `no-restricted-globals` 强制），不跳过用例，中文行为句标题，复用 `test_case_factory`；
  - 前端 `vue-tsc --build` 通过、引擎 `tsc --noEmit` 通过、Prettier `format:check` 通过。
- **Git 历史质量高**：
  - 2026-05-30 → 2026-12-18 共 582 次提交，单一作者；提交粒度绝大多数是步骤内单一职责小提交；Conventional Commits 约 78%，标题英文、正文中文；标签有 `v0.0.1`–`v0.3.0` 与里程碑说明；分支/worktree 用于按步开发再合并，仅一次显式 revert；工作区干净，当前 HEAD 与 origin/main 一致；
  - 提交与文档步骤一一对应（`docs(step-xx)` → feat/refactor → `docs(step-xx): record delivery`），可追溯性很强。
- **性能方法的成熟**：跟手性诊断报告的 16 个实验组、空白页基准、GPU 对照、排除清单、方法局限，是很多人做多年都写不出来的工程调查；`pan_latency`、`render_hardware`、`bootstrapDevTools` 等自研工具也说明作者会为问题造仪器。虽然花了大量时间最终定位为环境（Edge 核显）而非代码，但产出的「平移期跳命中」CPU 优化与「删掉无效节流」同样有价值。
- **流程规则有实验精神**：`.prettierignore` 对绑定表/配置文件的豁免（保留「一行说明一行代码」的可读形状）、ESLint `persistence/entry-only`、pre-commit 跑架构路径/术语表/日期脚本、skills 配置（`.opencode` 忽略）——这些体现作者把「跟 AI 协作开发一个复杂项目需要什么约束」当作课题在实践。

### 8.2 缺陷与风险

- **自动化门禁缺位且当前已飘红**：
  - 无 `.github/workflows` 或其它 CI；质量门禁只靠本地未入库的 `.git/hooks/pre-commit`（且它只跑 check_dev_terms / check_architecture_paths / update_term_dates，不跑测试、type-check、lint、prettier、架构图排版）。
  - 当前只读检查：`npx oxlint .` 3 errors（`useRenderer.test.ts:138`、`input_state_notifier.ts:46` no-useless-spread；`input_wiring.test.ts:72` 未使用参数）；`npx eslint .` 4 errors（`vue/multi-word-component-names` 报 `Graph.vue`/`Dock.vue`/`Toolbar.vue`；`pointer_feedback.ts:17` 空接口）；`format_architecture_blocks.py --check` 4 行失败；`pnpm lint` 脚本本身带 `--fix`（CI 不友好且会直接改源码）。
  - 这些不是「代码烂」的信号，而是「门禁没接上导致破窗」的信号：规则与命名习惯冲突未裁决（`Graph.vue` 是核心组件）、格式检查成了独立口令、test/type-check/lint/format 没有一条 `verify` 命令，靠自觉。
- **测试覆盖的盲区与「绿得安心」的错觉**：
  - 无覆盖率配置/阈值；无组件测试（`.vue` 零渲染测试）、无 E2E/浏览器自动化、无可视化回归；真实交互只能靠手工 + 诊断报告；
  - 关键失败分支（createRootGraph 提交失败、deleteGraphTree 提交失败、ensureWorkspaceRoot 写失败、registerAllGraphs 枚举失败）无测试；
  - 测试数量多但集成深度不均：`operation_controller` 仅 2 个测试、`deconstruct` 无测试；前端测试对 `jsdom` 补丁了 `Blob.text`、`fake-indexeddb`，但 `HTMLCanvasElement.getContext` 仍有未实现报错噪音；
  - 组件与装配链（`Graph.vue` 启动）靠 `views/input_wiring.test.ts` 等单点保护，真实挂载顺序（工具注册/全局表/冲突断言/renderer.mount/attach projection）没有集成冒烟。
- **文档体量与治理成本**：
  - `docs/` 297 文件、约 13MB（被跟踪 230 文件/3MB，`docs/临时文档/` 未跟踪 67 文件/9MB）；`prototypes/` 5.4MB 未跟踪；`backend/` 仅含被忽略的 venv（约 123MB，无业务代码）；仓库最大文件是 14MB 字体。
  - 文档时效问题（见 2.2）表明「文档作为代码」需要和代码一样的清理与归档策略：例如把「现役规格」「历史决策档案」「实验记录」分目录/加状态 banner，或把不具备当前 API 语义的旧文档移到 archive。
  - 被跟踪的过期文件：`frontend/project_status.txt`（早期 git log/旧文件清单）、`frontend/README.md`（Vite 默认模板）；根 README 对 Node 版本（>=22.12）与 `engines`（^20.19.0 || >=22.12.0）口径不一致。
  - 历史提交里有两次 4500 文件级别的提交（初始导入与清理 venv），clone 体积受影响（非当前可改，但建议未来若迁移仓库可用 groom）。
- **依赖与工具链**：
  - Vue 3.5、TS ~6.0、Vite 8、Vitest 4、ESLint 10、pnpm 11、Cytoscape 3.33 都是很新的版本，个人项目没问题，但升级与生态兼容需要持续跟进；
  - 两个较小的 Cytoscape 生态包（`cytoscape-popper`、`cytoscape-canvas`）长期维护性需要留意；两处 `as unknown as` 补 Cytoscape 私有类型，说明官方类型覆盖不全，升级时可能再遇。
- **开发/测试设施泄漏与仓库边界**：`main.ts` 无条件导入 `dev/bootstrap` 与 `dev/pan_latency`（生产暴露全局与 3 个 window 监听）；`docs/临时文档/perf-test.html` 等诊断资料不在版本库（有意，但方法结论已进报告，影响可复现性）；`.opencode`、`.slim`、prototypes 等在本地被忽略，说明项目外围还有大量工作产物，交接/重现外部视角时不完整。
- **单人项目结构性风险**：bus factor = 1；大量隐含知识在「作者 — AI 协作规则」的上下文里（AGENTS 的写法、skill、步骤文档），外人接手需要读 400 行 AGENTS + 14 个目录规则 + 术语表 + 历史报告；同时项目的时间投入强度（7 个月 582 commits、多次精确测量）可能难以持续，scope 又远大于当前交付，建议主动砍掉/冻结一部分长期未接线的能力与文档，降低维护面。

---

## 九、具体缺陷与风险清单（代码级）

> 分级：**A** = 确定的逻辑缺口/用户可见错误（阅读代码可确认，建议优先修）；**B** = 合理推断的运行时风险（建议补测试/实测确认）；**C** = 死代码/文档漂移/卫生问题。

### A. 确定的逻辑缺口

> 引擎层的缺陷（`applyBatch` 丢弃偏好 issues、`add_graph` 覆盖、`delete_graph` 逆元、`collapse` 覆盖、`internalize` 跨树/递归、`induce` 对齐、引用穿透等）已集中列在 §4.4，不在此重复；以下为 Runtime/持久化/工具/输入层的问题。

- **用例层忽略提交结果**（`frontend/src/graph/use-case/`）：
  - `createRootGraph` 在 `commitBatchToGraphs` 失败时仍返回 `graph.id`；`NavigationPanel` 会 emit 切图到不存在的图。
  - `deleteGraphTree` 失败仍执行 `clearLastActiveRootId()`；且当前根检查在入队前（TOCTOU）。
  - `ensureWorkspaceRoot` 不检查提交结果；`registerAllGraphs` 在 `listGraphIds` 不可用时无返回值地早退，连锁导致 `restoreLastActiveRootId` 清掉 lastActiveRootId。
  - 这些方法均有明确修复方式（检查 `validation.valid` / 让 `registerAllGraphs` 返回是否成功 / 失败时保留指针），应优先补测试并修。
- **`applyLogEntry` 全跳过仍成功**：当 `buildBatchesFromLogItems` 把所有 item 都跳过（batch 为空）时，cursor 仍前移、返回 `ok: true`，用户看到「撤销成功但图没变」。
- **`importGraphTree` 失败不回滚**：后置条件 2/3 失败时信封数据已落库却返回 `storage-failed`；应在文档层明确或加入补偿/重试/提示。
- **Esc/右键优先级与设计冲突**：无条件 `mediator.deactivate()`；预览态按 Esc 直接退工具；通知面板可见时不先关面板。
- **图同步后不重算命中**：`recomputeHit` 未接线；`capturePointer` 未接线（拖出窗口外丢 up 的风险）。
- **`GraphFloatingWindow` 摘要编辑已移除**：`NodeData.summary` 与 `KnowledgeNodeData.summary` 数据仍在，但浮空窗只编辑 label；`handleFloatingConfirm` 中注释「摘要编辑已移除」仍把旧 summary 传回，是半成品残留。
- **`add_edge` 碰撞判定不一致 + 静默失败**：`previewAddEdge` 用空半径覆写表；`selectEndpoint` 碰撞/非法静默 return；`SIZE_OWNER` 未在退出时清空。
- **`preview_*` 每帧 `new Date()`**：与时间戳约定冲突，且每次移动都携带新时间；建议由调用方传入固定占位 executedAt。
- **`DraftNode` 草稿可被空白点击覆盖**：`freezeDraftAtPointer` 无条件重置草稿；`add_node` 占位碰撞时仍留原位。

### B. 合理推断的风险（建议实测/补测试）

- **响应式更新可能滞后**：`registerAllGraphs`、`importGraphTree` 原地改 `graphRegistry` Map；`shallowReactive` 不触发 `graphView`/投影 watch → 导入覆盖当前图后画布可能显示旧对象。建议改为返回新 Map 引用替换或暴露显式 refresh。
- **`Graph.vue` 卸载不释放 mediator/hintBadge**；`useRenderer.mount()` 无重复挂载守卫；HMR/重挂载可能残留 DOM/订阅/cy。
- **启动期 `registerAllGraphs` 与后续步骤不在同一串行任务**：UI 未挂载时风险低，但与「四入口∨导入 ⇒ 经队列」的字面契约不符。
- **性能热点**：每 pointermove 的 `syncFromGraphData`（O(V+E) 映射 + `cy.json` + `cy.resize()` + 样式重放）、每帧两次 `declareStyles` 的全量 owner 计算、add_node 每帧新 id 导致 Cytoscape 元素 churn；实际卡顿阈值需大图实测（可用现有 `panLatency`/Performance 录制）。
- **`operation_controller` 与 `GraphModeSelector` 残留风险**：若未来有人误挂载 `GraphModeSelector`，会出现 `induce([])` 等假接线；`operation_controller` 的 `induce/internalize` 缺测试、直接调 `commitBatchToGraphs`。
- **跨标签页数据覆盖**：无版本检测/广播；用户开两个标签页编辑同一根图时，后保存覆盖前保存。
- **单例首注定稿/重挂载**：`setGlobalBindings` 首次注入即定稿，依赖模块缓存不失效；`GraphModeSelector` / `mediator` 等单例在 HMR 下行为可能不同。

### C. 死代码、文档漂移与卫生

- `frontend/src/components/GraphModeSelector.vue` 全仓无人引用；`frontend/src/ui/operation_controller.ts` 双轨遗留（explore/unearth 空实现，TODO Phase 3）。
- `packages/graph-engine/src/types/cognitive_operations.ts` 整文件导出但零消费。
- `frontend/src/feature-tools/capabilities/interaction/selection.ts`、`box_selection.ts` 零生产消费者；渲染层无框选原语；`feature-tools/AGENTS.md` 却把框选写成现状。
- `feature-tools/AGENTS.md` 的「每个工具独立 bindings.ts、不折行」与当前内联 config 的实践冲突（`.prettierignore` 也在豁免 config）。
- `searchNodes`、`replayGraph/replayToStep`、`adjustDistance/adjustOrbit/orbit/pathLayout` 等引擎 API 前端零消费；`SearchPanel` 本地实现搜索（设计写搜索由 GraphEngine 统一实现）。
- 文档/注释过期：`docs/设计/图谱设计.md` 死链；`项目术语表.md` localStorage；`开发术语表.md` `'cognition'`；`packages/graph-engine/src/index.ts` 头注释整套旧世界；根 AGENTS `new Date()` 指向已删除的 `preview_engine.ts`；`useNavigation` 注释称 registry 只持当前树；`Graph.vue` 注释称清空选中集；`Toolbar.vue` blur 注释错位。
- 文档遗漏：根 AGENTS 持久化层未列 `categories/ui_state.ts`；`graph/utils/AGENTS.md` 文件名过期；`use-case/AGENTS.md` 漏 `useLifecycle`；旧审查报告未标关闭状态且引用 `CLAUDE.md` 等旧路径。
- 仓库卫生：`frontend/project_status.txt` 过期快照被跟踪；`frontend/README.md` 是 Vite 模板；`main.ts` 生产导入 dev 工具；`format_architecture_blocks --check` 失败 4 行；无 CI；`pnpm lint` 默认 `--fix`；ESLint 组件名规则与既有命名冲突未处理；14MB 字体与历史大提交为体积/整洁度注意项。
- 设计/实现小冲突：节点数量偏好默认关（与设计默认开冲突）；`GraphKind` 的 learningBlock/commonLayer 无完整规则与 UI；`degree` 作为持久化值需要每次边变更同步维护（有逆元注释，足够细致，但仍是容易漂移的冗余字段）。

---

## 十、改进建议（按优先级）

### P0 — 让核心价值成立（产品闭环）

- **先打通一条端到端的认知操作路径**：让 `deconstruct` 有一个真实可用的 UI 入口（重写/接入模式切换，或暂时把「解构」放进常驻工具栏并删掉孤儿 `GraphModeSelector`），再逐步把 `induce` / `internalize` / `diverge` 接进工具栏/用例层，删除或迁移 `operation_controller`。
- **删除/隔离旧双轨**：清掉 `GraphModeSelector.vue`、把 `operation_controller` 的有效逻辑迁到 `feature-tools` 工具或 `use-case/`，不要让「死 UI + 假接线」继续存在；`types/cognitive_operations.ts` 要么删要么标 experimental。
- **修掉已确认的提交失败语义**：`createRootGraph` / `deleteGraphTree` / `ensureWorkspaceRoot` 检查提交结果；`registerAllGraphs` 暴露失败；补相应测试（这些是数据信任问题，不是小 bug）。
- **给用户一个 5 分钟起步路径**：内置示例图/导入示例/首次引导（至少一张可交互的提示卡），空状态引导「添加第一个节点」「试试添加虚节点与无向虚边」；同时把 `dev/bootstrap` 从生产入口剥离（`import.meta.env.DEV` 或仅 dev 模块动态加载）。
- **明确当前 MVP 承诺**：要么把「画图/节点边编辑 + 根图管理/导入导出」打磨为可发布的 v0.1（并诚实命名），要么补齐认知闭环再发布；不要同时让 README 的宏大愿景与仅可画图的现实并存。

### P1 — 可用性、可信度与体验

- **评价「可发现性」**：给工具按钮加 `aria-label`/`aria-pressed`/可见文本或更明确 tooltip；把所有快捷键做成一页可查帮助（当前分散在 tooltip 与悬停 kbd）；让悬浮反馈/提示真正说明「当前可做什么」；修复 `hint_badge` 的 `?` 常驻与 `tone: invalid` 未用。
- **统一交互优先级**：按设计实现 Esc/右键的上下文栈（通知面板 → 预览 → 工具手势 → 工具），修 window/document 捕获顺序导致的重复处理；给通知面板「取消」按钮做条件化（只有真的可取消的动作才显示）。
- **接上 `recomputeHit`/指针捕获**，修 stale hit 与拖出窗口丢失 up 的问题；`syncFromGraphData` 后触发重算；补对应测试。
- **错误与反馈的用户化**：统一错误文案（`Graph.vue` 自认 TODO）；区分业务校验错误/存储错误/工具提示；不要把存储错误塞进 `ValidationIssue.message` 一锅；加成功反馈和空/加载态；`partial-failure` 导入要有明确说明或补偿。
- **性能验证与降级**：对大图（数百节点）实测 `syncFromGraphData` 每帧成本；去掉/条件化 `cy.resize()`；为 `add_node`/`add_edge` 预览复用工作图与稳定临时 id；确保 `prefers-reduced-motion` 覆盖 `cy.animate`、viewport 与 CSS 过渡；考虑用户可关闭动画。
- **无障碍与输入替代**：focus 样式、键盘操作替代 hover/拾取/放落、aria-live 通知、对比度检查；明确触屏支持时间表（若不做，在文档与 UI 提示中说明当前桌面鼠标优先，避免误导）。

### P2 — 工程治理与长期健康

- **建立最低限度 CI**：`verify` 脚本串起 `type-check`（前后端）+ `test`（前后端）+ `format:check` + oxlint/eslint（不带 `--fix`）+ 三个仓库校验脚本；修复当前 7 个 lint 错误（组件名规则用 override 或改名；去掉空接口/no-useless-spread）；把 `format_architecture_blocks --check` 修复并纳入。
- **清理文档时效与结构**：把现役规格与历史档案分层；修死链与过期术语（图谱设计、项目术语表、开发术语表中的 `'cognition'`、`index.ts` 头注释、`preview_engine` 引用、旧审查报告状态）；给 `docs/开发文档` 旧报告加「快照，可能已失效」banner（或移 archive）；把「未实现/规划中」与「现状」明确区分，尤其 `feature-tools/AGENTS.md` 的框选与 bindings 约定。
- **测试补洞**：补 `local_storage` 单测、用例层失败分支测试、`deconstruct` 测试、导入后置条件失败的语义断言、组件/E2E 冒烟（至少能挂载 `Graph.vue` 并验证启动注册—工具注册—投影）；为回滚/竞态/多标签页写最小回归用例；考虑引入覆盖率统计（不一定要卡阈值，先看得见）。
- **性能与数据伸缩**：`listRootGraphIds`/`listRootGraphInfos` 避免 N+1 全量反序列化；`loadGraphToView` 返回语义明确（是否要求图已注册）；导入/导出增加 `format` 版本与未来迁移策略的占位；操作日志设上限或按需压缩；考虑为 `import_graphs` 的「写后失败」补补偿或放大错误呈现。
- **仓库卫生活偶**：删除 `frontend/project_status.txt` 与模板 README；根 `package.json` 加 `test`/`lint`/`verify` 脚本；把 `.git/hooks` 检查入库为可执行脚本；`pnpm lint` 拆 `lint:check` 与 `lint:fix`（CI 用 check）；把 `dev/` 导入按环境隔离；考虑字体子集化或加载策略。

### P3 — 长期演化与产品决策

- **选定主线并砍 scope**：编辑器 / 学习进度器 / AI 协作器 三条路中先押一条；冻结与主线无关的设计文档与引擎预留 API（可标 experimental），降低维护面积；对大而全的文档/规范做「够用就好」的裁剪。
- **补齐学习闭环（如果走学习工具路线）**：引入时间（复习/衰减）、检验（题/自测）、掌握度反馈；否则「学习状态可视化」容易退化为「漂亮的关系图编辑器」。
- **学习科学/工程可持续性**：给 dense 设计加一份对外可读的 1 页图解；考虑开源/协作者时补「30 分钟上手 + 新增工具 walkthrough」；单作者项目要预留接口文档与复现脚本（尤其是性能诊断、dev 工具）。
- **数据信任**：跨标签页冲突检测、日志持久化（已是 P3 步 09）、备份提醒、导出格式版本化；若未来接云/后端（`backend/` 空壳），提前定义本地优先的合并/同步语义。

---

## 十一、评价本身的方法局限与不确定项

- 本次评价以静态阅读 + 已有自动化结果为主；未启动 `pnpm dev` 做浏览器级交互验证、未构建生产包、未做真实性能基准；所有「体验推断」「响应式推断」「HMR 风险」需以实测确认。
- 未使用真实设备/屏幕阅读器/不同浏览器与 GPU 环境；视觉评价以 Chromium 浅色桌面为隐含前提。
- 测试运行结果为调研时点（前端 57 文件/577 测试、引擎 26 文件/251 测试全部通过；type-check、format:check、架构路径/术语表脚本通过；只读 oxlint/eslint/架构图排版校验存在上述错误）。工作区在评价期间未修改任何源码。
- 部分历史审查报告是 2026-08/09 的快照，个别结论（如 compose P-1、返回形态统一、字段派生化）可能已被后续修复；本文仅在能与当前代码/测试互相印证时引用，仍建议以最新代码为准。
- 未逐一核对 582 次提交的完整历史与所有未合并分支（`archive/12-before-v2` 等）；未核对 Vercel 线上部署是否等于当前 HEAD。
- 几处需与作者确认真实意图/实测的边界：`internalize` 保留 `childGraphId` 是有意约束（commonLayer 与 parent 同树）还是缺陷；`applyBatch` 成功路径丢弃偏好 issues 是否是有意的「只回 error」策略；跨图引用节点存在时删除源节点是否另有前端清理批次（若没有则几乎无法删除）；导航卡片面板打开时点击 Teleport 到 body 的浮空窗是否会被误判为「卡片外点击」而关面板；`add_node` 草稿态点空白是否在真实 DOM 事件下可达；HMR 重挂载下的 cy/hintBadge 残留是否实际可复现。
- 评分是主观综合印象，用于表达相对优先级，不是可复现的度量；对于「产品完成度」的判低，是基于「当前 UI 可达能力」而非「作者投入的努力」——两者必须分开。
