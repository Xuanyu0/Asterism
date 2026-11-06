# 15-Graph.vue 重新组织

---

## 发现者:@oracle（15.1 审查）

### 需要用户确定项

#### G3：容器缺失复用了「处理函数拒绝」的文案

* 状态：⏳ 待确认
* 位置：`frontend/src/views/input_wiring.ts`（`reportInputRejection`）
* 问题：该函数同时服务「处理函数拒绝」与「画布容器缺失」，文案固定为「输入绑定的处理函数抛出了未捕获异常」。
* 影响：仅开发者 console，归因误导；该文案是旧版原样搬运，本片未引入。
* 建议：拆成两个出口或参数化首句；本片沿用旧行为，不扩 diff。

#### G4：容器缺失分支不会解绑已有捕获者

* 状态：⏳ 待确认（当前不可达）
* 位置：`input_wiring.ts`（`mount` 的容器检查）
* 现象：先成功挂载、随后以容器为 null 再次调用 `mount` 时，提前返回而不解绑旧捕获者。
* 影响：`Graph.vue` 只调用一次，实际不可达。
* 建议：若未来支持多次 `mount`，把 `capturer?.detach()` 提到容器检查之前。

### 可改进项

#### G5：装配测试的覆盖缺口

* 状态：⏳ 待确认
* 位置：`frontend/src/views/input_wiring.test.ts`
* 现象：未断言 `activeBindings` 接线、分派器拒绝出口、容器身份、重复挂载的「先解绑后挂」顺序。
* 建议：M2 前补齐，或在输入层测试已覆盖的前提下接受。

#### G6：`console.error` spy 手工恢复

* 状态：⏳ 待确认
* 位置：`frontend/src/views/input_wiring.test.ts`
* 现象：断言失败时 spy 不会恢复，可能污染后续用例。
* 建议：`afterEach(vi.restoreAllMocks)`。

#### G7：架构图未登记 `views/input_wiring.ts`

* 状态：⏳ 待确认
* 位置：根 `AGENTS.md` §项目架构
* 现象：新增模块未入图；`input/` 与 `feature-tools/ui-feedback/` 的层归属未逐项列出。
* 建议：规划阶段统一更新（需用户许可）。

#### G8：值 import 未按子系统分组

* 状态：⏳ 待确认
* 位置：`input_wiring.ts` 的 import 区
* 现象：`@/input`、`@/graph`、`@/feature-tools` 未按空行分组。
* 建议：按 `Graph.vue` 的既有习惯分组。

### 已修正（契约）

#### C1：1.1 与 1.2 的 import 边界矛盾

* 状态：✅ 已修正
* 位置：`提示词/15-Graph.vue重新组织/15.1-输入接线.md`
* 问题：1.1 禁止 import 工具层模块，1.2 要求 `mount` 内注册反馈，而反馈位于 `feature-tools/ui-feedback/`。
* 处理：1.1 改为「不 import 工具语义模块；`ui-feedback` 作为输入通路的输出例外」。

#### C2：容器缺失时反馈是否注册

* 状态：✅ 已修正
* 问题：契约 1.2 的顺序要求反馈先注册，而不确定事项的措辞又倾向「无画布则无反馈」。
* 处理：明确为「仍注册，由 `dispose` 兜底注销」，与既有行为一致。
