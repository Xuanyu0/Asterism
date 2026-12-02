# Asterism

## 核心定义

- **狭义 GraphData**：`packages/graph-engine/src/types/graph_data.ts` 中需要持久化存储的图结构类型。
- **广义 GraphData**：需要持久化存储的图数据 + 由持久化存储图数据在运行时派生出来的数据。
- **GraphEngine**：框架无关、本项目特定义下无副作用（不通过引用修改外部数据）的广义 GraphData 状态迁移引擎，是系统中所有 GraphData 转换操作的唯一入口。
- **Runtime 状态与图业务层**：位于前端的 GraphData 状态所有者，负责持有运行时状态、编排引擎操作（调 Engine → 后处理）、实现持久化 I/O；框架绑定（当前为模块级单例 + Vue）。内部再分两层：
  - **graph_store.ts（数据核心）**：公开能力为四入口。
  - **use-case/（业务用例层）**：图数据业务逻辑的封装，经 store 公开状态访问共享运行时数据。
- **Cytoscape 渲染与交互层**：GraphData 的只读映射/拷贝。接收 GraphData 渲染到画布，捕获交互事件后经工具交互逻辑层（feature-tools/）回流至 Runtime。
- **工具**：前端页面中用户主动激活的状态。在此状态下，用户的画布交互（点击、拖拽）被解释为该工具特有的语义，并最终转化为对 GraphData 的修改。按交互入口分为两类：
  - 常驻操作栏工具：通过工具栏按钮激活
  - 模式工具：先进入 Cognition 或 Arrangement 模式，再选择具体操作
- **工具交互逻辑层**：用户与工具的交互通道，采用"水平分层 + 垂直自包含"混合架构——水平分层提供所有工具共享的按钮定义、生命周期管理与事件转发；垂直自包含使每个工具独立持有自己的激活状态、光标样式与画布交互处理。

## 命令

```bash
# 启动前端开发服务器
pnpm dev
# 手机联调：建立 adb 端口转发
# 运行前提（数据线连接 + RNDIS + USB 调试已授权 + platform-tools + dev server 已启动）
./scripts/phone_dev.sh
# 跑所有前端测试
pnpm --filter frontend test
# 跑所有 GE 测试
pnpm --filter @my-project/graph-engine test
# 前端类型校验
pnpm --filter frontend type-check
# GE 类型校验
pnpm --filter @my-project/graph-engine type-check
# 格式化前端 src 与引擎 src、tests（prettier；不含 docs、md、前端 tests）
pnpm format
# 格式化单个文件（自动读取根 .prettierrc.json 配置）
npx prettier --write <文件路径>
# 格式化项目级 AGENTS.md 架构图（显示列对齐，纯空白重排；md 不参与 prettier）
python3 scripts/format_architecture_blocks.py --write
# 校验项目级 AGENTS.md 架构图排版（只读；不合规时退出码 1）
python3 scripts/format_architecture_blocks.py --check
```

### 测试文件约定

- vitest `globals: true` 已启用。`test` / `describe` / `expect` / `beforeEach` / `afterAll` / `vi` 均为全局函数，`.test.ts` 文件中**禁止** `import { ... } from 'vitest'`。
- 使用 `test()`，禁止 `it()`。
- 测试物理位置：前端 `frontend/src/**/*.test.ts`（单元 / 组件）+ `frontend/tests/**`（Runtime 集成）；引擎仅 `packages/graph-engine/tests/**`。

## 项目定位

- **Graph Engine 开发目标**：让用户当前的学习 / 认知 / 研究状态可视化、可形式化表达。
- **Asterism** 在管理学习者与知识之间的**学习状态**，而不是认知/知识本身。

## 技术栈

### 前端

- Vue 3 (Composition API + `<script setup>`)
- TypeScript 6.0
- 模块级单例 store（`useGraphStore`，非 Pinia）
- Tailwind CSS v4
- Cytoscape.js 3.33
- pnpm（禁止 npm / yarn）

### 后端（规划中）

- FastAPI (Python)

### 数据库（规划中）

- Supabase

### AI（规划中）

- LangChain
- LangGraph

### 开发环境

- WSL Ubuntu + VSCode

### MVP 阶段暂不启动

- FastAPI 后端
- Supabase 集成

## 文档地图与任务落点

先按「我要做的事」定方向，再读「先读」。

| 我要做的事 | 先读 |
| --- | --- |
| 查设计概念 / 设计名词 | [设计术语表](docs/设计/设计术语表.md) |
| 查代码标识符 | [开发术语表](docs/开发文档/开发术语表.md)（只做检索索引，**不定义文件 / 目录 / 层**） |
| 查文件 / 文件夹 / 分层的定义 | 本文件 §项目架构 |
| 查交流口径 / 项目术语 | [项目术语表](项目术语表.md) |
| 写 / 改代码注释 | [注释资料](FOR-AGENTS/注释资料.md) |
| 了解设计意图 / 交互规则 | [docs/设计/](docs/设计/)（L1，最高权威，只读） |
| 查开发历史 / 过程文档 | [docs/开发文档/](docs/开发文档/)（历史快照，不代表当前 API） |
| 了解目录局部规则 | 该目录及祖先目录的 `AGENTS.md`（见下） |
| 理解架构 / 依赖方向 | 本文件 §项目架构 |
| 编写 / 修改架构图 | [分层森林图详细规则](FOR-AGENTS/分层森林图详细规则.md) |
| 查阅外部技术文档 | [Vue 3](https://cn.vuejs.org/guide/introduction.html)、[HTML](https://developer.mozilla.org/zh-CN/docs/Learn_web_development/Core/Structuring_content)、[CSS](https://developer.mozilla.org/zh-CN/docs/Learn_web_development/Core/Styling_basics)、[Tailwind CSS](https://tailwindcss.zhcndoc.com/docs/styling-with-utility-classes)、[Cytoscape](https://js.cytoscape.org/) |

> 分工：**文件 / 文件夹 / 分层的定义看架构图；代码标识符的检索看开发术语表。**

当前版本 tag：`v0.3.0`。

### 目录就地规则（AGENTS.md）

本仓库存在多个 `AGENTS.md`。位于**项目根目录**的那份是**项目级 `AGENTS.md`**，承载全项目通行规则（含 §项目架构）；其余均为各目录的就地约定。下文及仓库其他文档中，凡单独写「`AGENTS.md`」而未加限定的，均指**项目级 `AGENTS.md`**。

各目录的就地约定写在该目录的 `AGENTS.md`：

- 项目级（项目根目录）：[AGENTS.md](AGENTS.md)
- 引擎：[packages/graph-engine/AGENTS.md](packages/graph-engine/AGENTS.md)
- 渲染：[frontend/src/cytoscape/AGENTS.md](frontend/src/cytoscape/AGENTS.md)
- 组件：[frontend/src/components/AGENTS.md](frontend/src/components/AGENTS.md)
- 组合式函数：[frontend/src/composables/AGENTS.md](frontend/src/composables/AGENTS.md)
- 开发工具：[frontend/src/dev/AGENTS.md](frontend/src/dev/AGENTS.md)

**发现机制**：改动任何目录前，先查该目录及其**祖先目录**的 `AGENTS.md`。
**优先级**：目录级 `AGENTS.md` 可覆盖**项目级 `AGENTS.md`** 的**默认习惯约定**（且必须在该文件内显式声明这是覆盖），但**不得覆盖项目级 `AGENTS.md` 的 §项目架构 契约与架构边界**。

### 术语表时效

#### 时间戳

**设计术语表**：`Last updated: 2026-09-23`
**开发术语表**：`Last updated: 2026-12-02`
**项目术语表**：`Last updated: 2026-09-20`

## 项目架构（分层森林图 · 顶层视图）

**怎么读这张图**：一张**分层 DAG**。
节点两类：
  - **抽象节点**：只是一种概念或架构层
  - **实体节点**：可以定位到文件或文件夹，或具体的一个数据

边也只有两类：
  - **组成目录树的边**：缩进 + 盒线
  - **数据流边**：`↓`

其他概念：

- **缩进 = 层级**（**相对规则**：根固定 `0`，每下沉一级缩进 `+4`；常规形态的取值为 根 `0` / 层与流 `4` / 层属性 `8` / 目录项与续行 `12`。根节点自带目录树时，其属性在 `4`、目录项在 `8`）
  - 层级别的节点的实现写成 基目录（相对仓库根）+ 目录树 的形式
- **层 = 黑盒**，按三行状态读：定义 / 实现 / 契约
  - `≝` 后接充要定义
  - 集合关系符后接实现
    - `=` 表示定义与实现一致
    - `⊂` 表示定义不包含实现
    - `⊃` 表示实现落后于定义
  - `s.t.` 后接契约，用命题逻辑语言表达，命题为真视作契约被履行
    - `∨ ∧ ¬` 与数学上的用法一致
    - `⇒` 理解为只要不是“前件真，后件假”就为真
    - `⟺` 理解为只要不是“两侧真值不同”就为真
- **数据流**：`↓` 独占一行，上是输入、下是输出、右是该步的转换动作
  - 层上方的 `↓` 是它的入口，下方的是它的出口
  - 多条 `↓` 按列排布：**一列 = 一条管道**，同行并列 = 并行管道
  - 读序行自上而下、行内自左而右
- **`§<层>: <实体节点>`** 引用已定义的层节点
  - 同一层再次出现（反馈 / 逆层序）时重锚
  - 也作为**列级来源/流向锚点**写在某列 `↓` 正上/下方
- 行末 `←` 表注解
- **`【】` 分类标记**（详见 [分层森林图详细规则](FOR-AGENTS/分层森林图详细规则.md) §5.7）
  - **【外部X】** 标非目录层（外部设施 / 事件源 / 库）
  - **角色标记** ＝ `<作用范围>的【角色】`，只标两类：
    - **<作用范围>的【枢纽】** ＝ **持可变状态、被大量单元共享依赖**的核心数据源（如 `graph_store.ts` = 前端修改图数据的）：改动扩散到所有层级，须串行窗口 + 全仓验证
    - **<作用范围>的【协调者】** ＝ **决定「<作用范围>」内各单元如何组合**的节点（如 `mediator.ts` = 工具层的、`views/Graph.vue` = 前端的）：改动须重验全部下游
  - 其余未标注者即**独立单元**（修改时请着重关注本层与本层各上下一层的信息）

> 编写规则（心智模型、节点三元组、数据流块、层级即缩进、其他符号、排版、待定事项）见 [分层森林图详细规则](FOR-AGENTS/分层森林图详细规则.md)；本节是阅读者向简略内容，不得与该细则冲突。

```text
Asterism
    ≝ 以"当前学习状态"为核心对象、以图论图为载体可视化学习状态的系统
    s.t. GraphData 唯一事实源 ∧ Cytoscape 仅 Renderer ∧ ¬内部代码标识符别名的使用
    s.t. ¬watch(deep:true)  ← GraphData 变更走引用替换，浅层 watch 足够；deep 有未知非预期行为；替代：去掉 deep 或窄化到叶子属性
    ← 未入图：*.test.ts、AGENTS.md、frontend/src/assets/、frontend/src/dev/、frontend/src/router/、frontend/src/App.vue、frontend/src/main.ts

    共享组合式函数
        ≝  收纳跨模块复用的 Vue 组合式逻辑、供各层横切共享的工具库  ← 设计意图见文末附
        =   frontend/src/composables/
            ├── useFloatingWindow.ts     ≝ 浮空窗单例
            ├── useCanvasFocus.ts        ≝ 画布视口定位请求单例
            ├── useDragPosition.ts       ≝ 通用窗口拖拽工厂
            ├── useOverflowDetection.ts  ≝ DOM 水平溢出检测工厂
            └── useAutoFade.ts           ≝ 依指针位置的通用自动淡化工厂

    浏览器本地存储（localStorage）【外部存储】  ← 外部设施，非目录层
        ≝ 存取视图状态的存储

    IndexedDB【外部存储】  ← 外部设施，非目录层
        ≝ 存取 GraphData 的存储，并提供单事务原子批写

    组件与装配层
        ≝  承载视图单元与页面装配的装配层
        =   frontend/src/components/ + frontend/src/views/
            ├── components/      ≝ 视觉单元
            └── views/Graph.vue  ≝ 承载页面装配的视图组件，并且是前端的【协调者】
        s.t. 装配层渲染 GraphView ⇒ 经 renderer.syncFromGraphData

    用户交互【外部事件源】  ← 非目录层
        ≝ 产生用户经浏览器 DOM 的原生输入事件的事件源
    
    ↓
    Native DOM events: click / double-click / hover / wheel / right-click / key
    ↓

    输入层
        ≝  持有全应用对画布事件的唯一的原生监听，把 DOM 事件规范化为五维事件并按当前作用域投递的输入层
        =   frontend/src/input/
            ├── types.ts                 ≝ 绑定声明、运行期观测与分派载体的定义处  ← 声明只作条件、观测只作数据，互不派生
            ├── input_state.ts           ≝ 画布的修饰键、渲染坐标、命中、条件补全的唯一来源  ← 只做状态持有与读写；不持模型坐标与滚动量
            ├── input_state_notifier.ts  ≝ 持有订阅者与最近观测、广播带载荷快照的独立通知模块  ← 不创建、不销毁呈现器，无 teardown
            ├── binding_match.ts         ≝ 运行期匹配与绑定表的注册期重叠判定
            ├── binding_builders.ts      ≝ 五种事件绑定的声明糖
            ├── event_capturer.ts        ≝ 全应用画布的唯一的原生监听持有者  ← 另有中键平移的无条件移动出口
            ├── binding_dispatcher.ts    ≝ 绑定表中首条命中即执行的事件分派器
            └── utils.ts                 ≝ 输入层的无状态纯函数（命中等值判定）
        s.t. ¬判断键位语义 ∧ ¬决定谁响应

    ↓
    DispatchedInput（条件侧：设备 / 形态 / 按键 / 命中种类|通配 / 修饰键；观测侧：渲染与模型坐标 / 成对命中 / 滚动量 / 按键与修饰键）
    ↓ 分派器取 mediator.activeBindings()：全局表与当前子工具的绑定表（双来源，由分派器合并）
    ↓

    Cytoscape 渲染与交互层
        ≝  持有 Cytoscape 实例、渲染到画布并对外暴露相机 / 命中 / 元素样式原语的渲染层
        =   frontend/src/cytoscape/
            ├── useRenderer.ts       ≝ 渲染运行时 Cy 单例唯一持有者，并且是渲染运行时状态的【枢纽】
            │                        s.t. 渲染 GraphData ⇒ 经 syncFromGraphData 唯一入口
            ├── utils/cy_coords.ts   ≝ 容器坐标 → 模型坐标的换算
            ├── utils/mapper-utils/  ≝ 元素映射与私有 Cy 样式转换器  ← 含：GraphData → CyElements、折叠过滤、视觉样式映射、高亮
            ├── cy_style.ts          ≝ Cy 视觉样式配置
            ├── cy_popper.ts         ≝ 把浮空窗元素锚定到 Cy 图元素上的定位适配器
            └── cy_canvas.d.ts       ≝ Cy 扩展类型声明
        s.t. ¬持有 GraphData 引用 ∧ ¬修改 GraphData

    ↓
    binding.run(data)：观测在绑定里进入工具，匹配只读条件，渲染层只作为原语被调用
    ↓

    工具交互逻辑层
        ≝  负责操作、认知、布局与默认工具的管理与定义、按绑定表路由到活跃工具的当前子工具、工具自包含地完成选择/预览/确认的工具层
        ⊃  frontend/src/feature-tools/
            ├── types.ts             ≝ 工具系统类型契约接口
            ├── mediator.ts          ≝ 工具生命周期管理的中介者，并且是工具层的【协调者】
            │                        = { activeToolId, activeHandler, defaultHandler, register, activate, deactivate, onConfirmSelection, onClearSelection, onRightClick, setGlobalBindings, hasGlobalBindings, activeBindings, assertBindingConflicts }
            │                        s.t. 同一时刻一个活跃工具 ∧ (deactivate ⇒ 恢复 default 工具) ∧ ¬存在"无工具"状态
            │                        s.t. handler 异步拒绝 ⇒ 经 reportToolHandlerRejection 上报  ← 不静默丢弃
            ├── tools/default_tool/  ≝ 无其他工具激活时承接画布点击的默认工具  ← 交互流程：点节点/边 → 浮空窗 → 确认后写入
            ├── tools/toolbar/       ≝ 常驻（操作）工具栏的按钮配置与各工具处理器
            ├── tools/cognition/     ≝ 认知工具的处理器  ← 设计意图见文末附
            │                        ⊃ {deconstruct}
            └── preview/             ≝ 预览模拟管道
                                     s.t. ¬写持久化 GraphData
        s.t. ¬直接写 GraphData ∧ (写 GraphData ⇒ 经 commitToCurrentGraph ∨ commitBatches) ∧ ¬(存储 GraphData ∨ UI 模式切换)
    
                                                                                                                          §组件与装配层                  §组件与装配层                               §组件与装配层  ← 数据源的临时入口，未来计划移除
    ↓                                                                      ↓                                              ↓                             ↓                                          ↓
    operations / batches                                                   graph ID (switch request)                      navigation mutations          graph data file envelope                   `Graph.vue` shortcuts
    ↓ single-graph `commitToCurrentGraph` / cross-graph `commitBatches`    ↓ `goToGraph` / `default_tool` double-click    ↓ create / rename / delete    ↓ `importGraphTree` / `exportGraphTree`    ↓ `useGraphOperation.undo` / `redo`

    Runtime 状态与图业务层
        ≝  持有 GraphData 状态、作为其唯一事实源与用户图操作的唯一写入口、编排引擎操作、封装业务用例、经持久化层读写的状态层
        ⊂  frontend/src/graph/ + frontend/src/ui/
            ├── graph_store.ts                 ≝ GraphData 的唯一事实源与用户图操作的唯一合法入口，并且是前端修改图数据的【枢纽】
            │                                  = { loadGraphToView, commitBatchToGraphs, undo, redo }
            │                                  s.t. (store 公开合法入口 ⟺ loadGraphToView ∨ commitBatchToGraphs ∨ undo ∨ redo)
            │                                  s.t. ¬(Draft ∈ store) ∧ ¬(Cytoscape ∈ store)
            │                                  s.t. baseValidationResult ≠ null ⇒ 拒绝一切写入（含 undo / redo 重放批）
            │                                  s.t. 持久化写失败 ⇒ (storageError ≠ null ∧ lastValidationResult 不承载存储失败)
            ├── serial_queue.ts                ≝ store 四入口与信封导入共享的 in-flight 串行执行队列  ← 异步化后恢复四入口的同任务内原子语义
            ├── use-case/useGraphOperation.ts  ≝ 承接工具层写入、把操作批次提交给 store 的图操作用例  ← 本层设计意图见文末附
            ├── use-case/useNavigation.ts      ≝ 负责根图谱树的创建、重命名、删除与切图的导航用例，并且是图数据修改与持久化的【协调者】
            ├── use-case/useLifecycle.ts       ≝ 负责启动装配与上次视图恢复的生命周期用例
            ├── use-case/export_graphs.ts      ≝ 按根图树组装导出信封的导出用例
            ├── use-case/import_graphs.ts      ≝ 预检与信封导入的导入用例  ← 例外：经持久化层整段原子写入后重注册，不走 store 四入口（也许需要进一步界定安放位置）
            ├── use-case/semantic_gate.ts      ≝ 前端写路径的语义校验统一入口  ← 组装假想态 + 调引擎语义规则 + 命中 error 上报
            ├── utils/                         ≝ graph/ 域下无状态的辅助
            └── ui/operation_controller.ts     ≝ 认知与布局操作的编排控制器  ← 历史遗留，待迁 feature-tools/
        s.t. 内部单向依赖：业务 → 用例 → store
        s.t. (store 四入口 ∨ 信封导入) ⇒ 经 serial_queue.ts 串行化
        
                         §Runtime 状态与图业务层: ui/operation_controller.ts
    ↓                    ↓
    registry + batch     operation params
    ↓ `apply_batches`    ↓ `compose`
    
    GraphEngine
        ≝  定义、转换 GraphData 的纯函数式引擎  ← 所有 GraphData 转换操作的唯一入口
        =   packages/graph-engine/src/
            ├── types/           ≝ 类型定义
            ├── compose/         ≝ 承载"有实际语义与用户价值的一次编排操作"的编排函数集
            │                    s.t. 只产出 operations / batches ∧ ¬执行 ∧ 返回值由原子操作构成
            ├── core/            ≝ 执行原子操作、维护事务边界与日志回放的核心函数集
            │                    = {apply_batch、apply_batches、create_graph_reversal、create_reversal_in_graph、derive、execute_graph_operation、execute_operation_in_graph、layout_parameters、replay、rules/、utils/}
            │                    s.t. (时间戳 = 调用方经 executedAt 传入) ∧ (replay 外 ¬new Date()) ∧ (对象级 createdAt/updatedAt = 操作携带值 ?? executedAt)
            │                    s.t. (硬性不变量 ⇒ 永远校验) ∧ (语义规则 ⇒ 调用方按需调用) ∧ (偏好规则 ⇒ 按偏好开关表)
            ├── infrastructure/  ≝ 纯查询与几何计算的算法集
            └── index.ts         ≝ 包的公开入口
        s.t. ¬副作用 ∧ ¬I/O ∧ ¬框架依赖 ∧ ¬持久化 ∧ ¬持有状态
    
    ↓                                         ↓
    new registry (with new graph data)        new `lastValidationResult`
    ↓ `store.graphRegistry` reference swap    ↓ `store.lastValidationResult` reference swap
    new store.graphRegistry                   new store.lastValidationResult
    ↓

    §Runtime 状态与图业务层

                                       §组件与装配层: GraphNavigationCard.vue
    ↓                                  ↓
    graph reads / upserts / deletes    nav card position
    ↓ `loadGraph` / `commitGraphs`     ↓ `saveNavCardPosition` / `loadNavCardPosition`
    ↓                                  ↓

    持久化层
        ≝  持有浏览器存储访问能力、按数据类别存取 GraphData 与视图状态、并为跨类别一致性提供原子提交与信封导入导出的持久化层
        =   frontend/src/persistence/
            ├── index.ts       ≝ 本层唯一公开入口（纯 re-export 桶）
            ├── coordination/  ≝ 跨数据类别协调层
            │                  ⊃ {commit_graphs.ts、import_export_graphs.ts}
            ├── categories/    ≝ 单一数据类别层
            │                  ⊃ {graph_data.ts、view_state.ts}
            └── medium/        ≝ 存储介质：local_storage.ts 与 indexed_db.ts
        s.t. 调用方读写持久化数据 ⇒ 经 index.ts
        s.t. (跨类别写入 ∨ 信封导入导出 ∨ 图数据批写入 ⇒ 经 coordination/) ∧ (其余单类别读写 ⇒ 经 categories/)
        s.t. 底层介质访问 ⇒ 仅 medium/
        s.t. (localStorage 字面量 ⇒ 仅 medium/local_storage.ts) ∧ (IndexedDB 字面量 ⇒ 仅 medium/indexed_db.ts)
        s.t. 图数据批写入 ⇒ 全成或全败
        s.t. ¬(本层依赖组件与装配层 ∨ 工具交互逻辑层 ∨ Runtime 状态与图业务层)

    ↓ graph data (`graph:<id>`)    ↓ view state (`view-state`)
    §IndexedDB【外部存储】         §浏览器本地存储（localStorage）【外部存储】

    §持久化层
    ↓ loaded `GraphData` / graph ids / last active root id
    §Runtime 状态与图业务层

    ↓                       ↓
    new `graphView`         `lastValidationResult`
    ↓ `watch(GraphView)`    ↓

    §组件与装配层
                                          §工具交互逻辑层
    ↓                                     ↓
    `GraphView` (after reference swap)    preview graph
    ↓ `renderer.syncFromGraphData`        ↓ `renderer.syncFromGraphData`
    
    §Cytoscape 渲染与交互层

    ↓
    CyElements
    ↓

    Cytoscape Renderer【外部渲染器】  ← 外部库，非目录层
        ≝ 消费 CyElements 并把图绘制到画布的渲染器
```

> 契约：层间依赖**单向向下**：上层可 import 下层，反向禁止；`Runtime` 不得 import 上层，`cytoscape` 不得写 `graph_store`，`graph-engine` 不得 import `frontend`。各层契约以图中 `s.t.` 行为唯一权威表述，代码注释不复述。

**Architecture Graph Last Update At** `2026-11-19`

### 附：设计意图与约定

> 以下内容原先写在图内的 `s.t.` 位置，但它们不是可判定命题（属设计意图、使用惯例或待办），故移出图外、以散文记述。**图内 `s.t.` 只放可判定命题**。

1. **本地优先（Local First）** — 持久化只落浏览器本地存储，不引入远端存储或网络 I/O。
2. **组合式函数的横切共享** — `frontend/src/composables/` 下的组合式函数被多个模块横切复用，不参与单向数据流。
3. **输入层是唯一的监听持有者，渲染层不翻译事件** — 原生事件只由 `frontend/src/input/` 捕获与分派；渲染层只对外提供相机、命中与元素样式原语。
4. **渲染层不承担业务** — Cytoscape 层是 GraphData 的只读映射/拷贝：不保存业务状态，也不作为事实源。
5. **认知工具的迁移待办** — `induce` / `internalize` / `diverge` 仍走 `operation_controller`（`ui/`），待迁入 `feature-tools/tools/cognition/`。
6. **预览层不自行渲染** — `preview/` 只做模拟计算，不在自身上落渲染状态；渲染统一由调用方交给渲染层（见图中 `preview graph → renderer.syncFromGraphData`）。
7. **用例层不持有状态** — `use-case/` 只编排 store 与引擎，状态由 store 持有。
8. **业务逻辑归用例层** — 图数据业务逻辑写在 `use-case/` 中，不写进 store。
9. **`new Date()` 兜底的落点（实现快照，随代码演进更新）** — 作为兜底的 `new Date()` 仅存于 `core/replay.ts` 与前端 `commitBatchToGraphs`；`preview_engine.ts`、`dev/test_case_factory.ts` 里的 `new Date()` 是调用方自选的时间源，不算引擎兜底。

## 前端架构设计

### UI/UX设计指导

- 对于 UX，代码中的状态设计应当遵循用户在交互时可感知的最小**交互单元**
- 对于 UI 的架构设计，应当满足用户在页面上可见的最小可分类的**视觉单元**

---

## 代码规范

### 变量命名规则

- 长度随作用域变化（即：局部变量短小即可）
- 模块级作用域或对象内部跨多个函数体的共享变量命名必须明确，可以被检索

### 标识符别名（禁止）

禁止为项目**内部标识符**创建别名（第二个名字）。包括：

- 导出别名：`export { InternalName as PublicName }`
- 导入改名：`import { InternalName as LocalName }`
- 用 `type B = A` 为已有类型起等价别名；或为同一概念维护两个类型 / 函数 / 常量名（含标注"向后兼容别名"者）

一个概念只对应一个标识符。需要更名时，直接改定义处并同步全部引用，不保留别名。
理由：别名使同一概念出现两个可检索名，破坏 grep 定位与一致性（同义两名）。本项目唯一用户是开发者本人，旧名无外部兼容负担——这是 §早期开发策略 中"不写兼容代码"在标识符层的落地。

> 注：`type NodeData = KnowledgeNodeData | ReferenceNodeData` 这类**并集/派生定义**是定义新概念，不属别名，允许。

### 文件命名（snake_case）

所有 `.ts` 文件统一 `snake_case`：

- ✅ `graph_store.ts`, `graph_registry.ts`, `local_storage.ts`
- ❌ `GraphStore.ts`, `graphStore.ts`, `Graph_Store.ts`

其他两类：

1. **Vue 组件文件**（`.vue`）：统一 **PascalCase**（Vue 生态约定）
   - ✅ `GraphFloatingWindow.vue`, `GraphPermanentToolbar.vue`, `NotificationPanel.vue`

2. **Vue 组合式函数**（以 `use` 开头的 `.ts` 文件）：统一 **camelCase**（Vue 生态约定 + 区分于普通工具函数）
   - ✅ `useRenderer.ts`, `useDragPosition.ts`, `useOverflowDetection.ts`
   - ❌ `use_renderer.ts`, `useDrag_Position.ts`

### 缩进规范

**4 空格**。禁止 Tab，禁止 2 空格。

### 注释参考资料

任何要编写或修改代码注释（含单行注释与 TSDoc）的任务，动手前必须先阅读：[注释资料](FOR-AGENTS/注释资料.md)

委派编码子代理（fixer / designer 等）时，若其任务会编写或改动代码注释，须在委托指令中要求该子代理先阅读上述注释资料。

### Import 组织规范

强制分组 + 空行分隔
规则：

- 每组之间空一行
- `type` import 和普通 import 不要混在同一组

### 单次调用函数是否内联

内联的价值是防止阅读时跳来跳去，但前提是和提取成工具函数后一样"职责清晰、分块明显、注意力引导明确"。判断依据是**参数数量**——参数数量约等于提取的理解成本与耦合度：

| 场景 | 拆不拆 |
| --- | --- |
| 无参 / 单参，只调 1 次 | ✅ 允许提取（提取成本低、函数名即注意力引导），不强制内联 |
| 多参，只调 1 次 | ❌ 倾向内联（多参提取会把与主流程的耦合摊到函数签名上，读者仍需停下来想） |
| 被 ≥2 个函数调用 | ✅ 拆为辅助函数 |
| export 为公开 API | ✅ 独立函数及文档注释 |

### 私有函数放在文件末尾

模块内部辅助函数（不 export）按调用链从公开到私有的顺序排列，即私有函数放在文件末尾。阅读者自上而下先看到公开 API，按需跳转到末尾的私有实现。

```ts
// 推荐的顺序
export function publicApi() { ... }          // 公开函数在前

function helperA() { ... }                   // 私有辅助在末尾
function helperB() { ... }
```

> **适用范围**：非 `.vue` 的 TS 模块。`.vue` 组件的 `<script setup>` **不适用**本条 —— 区域私有的辅助函数留在它所服务的那一组内，见 §Vue 组件 script 的组织（按模板顺序分组）。

### Vue 组件 script 的组织：围绕`<template>`中的代码出现顺序分组

**目的**：降低审查时的往返跳转 —— 读 `<template>` 的某一块时，脚本里对应的代码就在同一相对位置。

**适用**：`.vue` 的 `<script setup>` 中**声明的分组与顺序**。

**三条规则**：

1. **共享段最前**：跨组复用的常量、组件契约（`props` / `emits`）、用例单例（`useXxx()`）置于 script 开头。
2. **其余声明按「它服务于模板的哪一块」分组**；组与组的先后**基本按该块在 `<template>` 中出现的顺序**。每组以分节注释声明管辖范围，注释里写**模板锚点**（如 `<ul class="root-list">` / `<form class="create-row">` / `<GraphExportDialog>`），**不写行号**（会腐化）。
3. **组内固定三段**：

| 段 | 内容 | 排序依据 |
| --- | --- | --- |
| 常量 | 本组专用常量 | 置于该组**最前**（先声明后使用） |
| ① 状态 | `ref` / `computed` / `let` | 该组对应模板中首次出现顺序 |
| ② handler | 模板绑定的函数 | 模板中绑定出现顺序 |
| ③ 私有辅助与生命周期 | 本组专用辅助、`onMounted` 等 | 按调用链：公开在前、私有在后 |

**细则**：

- **覆盖 §私有函数放在文件末尾**：`.vue` 组件**不适用**「私有函数置尾」—— 区域私有的辅助函数留在**它所服务的那一组内**，不下沉到文件末尾。
- **模板绑定而无脚本符号的**（如 `v-on:close="visible = false"` 这类内联表达式）不产生分组项。
- **同一符号被多组引用**时归**其首次出现处**；不得为它复制定义或另辟一组（代价见下）。
- 组间顺序由模板唯一决定，因此**可机器校验**（比对模板绑定序与脚本声明序）。
- **存量**：其余 `.vue` 组件按需迁移，不强制一次性改完（改动该组件时顺带对齐）。

**已知代价（接受）**：一个「特征」会被切散 —— 例如「导入」的入口按钮（`openImportDialog`）属操作栏组，而弹窗的状态与 handler 属弹窗组；且**模板重排会连带脚本重排**。这是为「顺序可推导」支付的代价。

### 就近声明（colocation）

前端非 OOP 的 TypeScript 模块中，类型/接口声明在**紧邻其使用者**的位置（而非集中堆在文件顶部）；函数之间仍遵守"公开在前、私有在末尾"。

### Vue 模板语法规范

**禁止缩写**。Vue 模板中所有指令必须使用完整形式，不准使用@或者:缩写：

### Markdown 文档格式

- 根 `.prettierignore` 已排除 `*.md`：Markdown **不参与 Prettier 格式化**，由手工维护。
- 表格统一**紧凑式**：单元格两侧各一个空格（`| 中文 | 英文 | 含义 |`），分隔行统一 `| --- | --- | --- |`，**不补空格对齐列宽**。

## 早期开发策略

- 错误消息的构造提取为私有辅助函数调用，不打扰核心逻辑代码的阅读
- 校验结果统一模式：GE 产出 `ValidationResult`，前端用例层统一写入 `graphStore.lastValidationResult`，UI 按 `issue.code` 区分提示；业务规则校验（如 title 非空、根图谱间唯一）下沉 GE 图级校验（注册表全量可查），前端不散落
- 本项目当前唯一用户是**开发者本人**（无外部 / 第三方用户）：不写面向外部用户的**数据兼容与版本迁移代码**，以保持代码简洁、核心逻辑突出。破坏性变更（含持久化字段 / 结构）由开发者自行承担——变更前按需备份本地数据（localStorage）
- 写完代码后自查代码本身是否利于未来变更（ETC：Easier To Change，易于变更），否则向上报告

## 设计决策权限

| 行为 | 允许 | 禁止 |
| --- | --- | --- |
| 在对话中提供设计建议、架构方案 | ✅ |  |
| 将自发的设计决策写入文档文件（`docs/` 下的任何 `.md`） |  | ❌ |
| 经用户明确许可后修改文档 | ✅ |  |
| 修改代码（`.ts` / `.vue` 等源文件） | ✅ 按现有规范执行 |  |

规则：

1. **文档修改必须由用户明确许可后执行。** 文档 = `docs/` 目录下所有 `.md` 文件 + 项目根目录 `.md`（含项目级 `AGENTS.md`）。
2. **不允许主动提出"要不要我把这个写进文档"。** 只在用户问到时回答"需要的话可以"。
3. **代码按现有规范自由修改**，无需额外确认。
4. 此规则旨在确保用户（而非 AI）是设计文档的唯一作者——AI 的产出进入对话和代码，不进设计文档。

## 文档层级与冲突处理

`docs/` 下三个子目录存在严格的权威层级：

| 层级 | 目录 | 角色 | 生命周期 | 内容 |
| --- | --- | --- | --- | --- |
| L1 | `docs/设计/` | 产品 spec | 持久 / 临时（灵感文档） | 用户亲手书写的设计定义、交互规则、视觉规范。描述产品意图与用户体验目标 |
| L2 | `步骤/` | 过程文档 | 临时（完成后归档） | 步骤文档和发现文档 |
| L3 | `提示词/` | 施工手册 | 一次性 | Agent 执行时的工程契约。包含功能需求、验收标准、scope guard、交互规则 |

**冲突处理规则**：

1. 出现设计冲突时，**优先参考上级文档**。L1 > L2 > L3。
2. 当施工 spec（L3）与设计文档（L1）的意图矛盾时，以设计文档为准。
3. 若施工 spec 未覆盖某话题，开发文档的结论为有效默认值。否则就根据 L1 设计自行推导，最后作为不确定项向上报告

## 该项目 Debug 的特效药

**注意**：修 BUG 时，不要一直推测，如果发现一个 BUG 有多个不确定的修改方向，应主动和用户协商尝试使用以下 Debug 的方法

- 个人推荐首先尝试 log 大法：在项目的流单向数据流下，专治**某一层数据修改异常**、**设计与执行不一致**、**没有 Debug 线索**
- 其次是针对 GE 的单元测试：GE 纯函数式编程，输出可复现。
