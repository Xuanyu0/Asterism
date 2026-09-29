# VS Code 键位解析机制（外部对标）

> 用途：为 [10-事件归属与上下文路由](../步骤/10-事件归属与上下文路由.md) 提供规划期参考（外部对标）。

- 取证时间：2026-09-29，基于 `microsoft/vscode` 仓库 `main` 分支与 code.visualstudio.com 官方文档。
- 标注惯例：**【已核实】** = 本轮直接读到源码/文档原文；**【推断】** = 由已核实事实推出的判断。核实不到的条目会**明说找不到**。
- 源码引用格式：`仓库内路径:符号`。文档引用以 URL。

---

## 1. 解析架构

### 1.1 声明来源与汇入

**【已核实】** 三条声明来源，最终汇成 `KeybindingResolver` 的两个构造参数：

- 内置（`KeybindingsRegistry` 内 `_coreKeybindings`）+ 扩展（`setExtensionKeybindings` 写入 `_extensionKeybindings`）→ 经 `KeybindingsRegistryImpl.getDefaultKeybindings()` 输出，作为 `defaults`。
- 用户 `keybindings.json` → 作为 `overrides`。
- 二者由 `workbench/services/keybinding/browser/keybindingService.ts:_getResolver` 拼成 `new KeybindingResolver(defaults, overrides, log)`。
- 证据：`platform/keybinding/common/keybindingResolver.ts:KeybindingResolver` 构造器；`platform/keybinding/common/keybindingsRegistry.ts:getDefaultKeybindings`。

**【已核实】排序细节（对转述的补正）**：排序不在 resolver 构造器里，而在 `keybindingsRegistry.ts:getDefaultKeybindings()` 调用的 `sorter`：先比 `weight1` 升序，再比 `command` 字典序，最后比 `weight2`。`overrides` **不做权重排序**，直接 `concat` 到末尾 → 用户键位天然最后、故优先级最高。

**【已核实】`substituteConstants()`**：resolver 构造时对每条 `when` 调 `substituteConstants()`；若结果为 `ContextKeyExprType.False` 则整条**丢弃**（不进 `_map`）。

### 1.2 `when` 谓词语言

**【已核实】** `platform/contextkey/common/contextkey.ts`：

- `enum ContextKeyExprType` 取值恰为 16 个：`False / True / Defined / Not / Equals / NotEquals / And / Regex / NotRegex / Or / In / NotIn / Greater / GreaterEquals / Smaller / SmallerEquals`（转述的集合准确）。
- `ContextKeyExpr.deserialize(serialized)` 内部走 `class Parser`（`_parser.parse`）。Parser 注释自述「产出**规范化**树而非原始语法树」。
- 表达式接口 `IContextKeyExpression` 含 `evaluate(context)`、`serialize()`、`keys(): string[]`、`substituteConstants()`、`negate()`、`cmp()`。
- `validateWhenClauses(whenClauses: string[])` 也在该文件，供 `_validateWhenClauses` 内部命令调用（`workbench/api/common/extHostApiCommands.ts`）——**只做语法校验**。
- 官方语法（`https://code.visualstudio.com/api/references/when-clause-contexts`）：`!` / `&&` / `||`（此前缀顺序同时也是优先级）、`==` / `!=`（`===` / `!==` 同义）、`>` `>=` `<` `<=`（两侧须有空格）、`=~`（正则，支持 `i s m u`，忽略 `g y`，无 `!=~` 需取反）、`in` / `not in`、`config.` 前缀。

### 1.3 上下文存储

**【已核实】** `platform/contextkey/browser/contextKeyService.ts`：

- `class Context implements IContext`：`_value = Object.create(null)`，含 `_parent` 与 `_id`；`collectAllValues()` 自父链合并并删去 `_contextId`。确为**扁平 `Record<string, any>` + 父链**。
- `AbstractContextKeyService.createScoped(domNode)` → `ScopedContextKeyService`；`createOverlay(overlay)` → `OverlayContextKeyService`。父链语义由此建立。
- `onDidChangeContext: Event<IContextKeyChangeEvent>`；事件对象有 `affectsSome(keys)` / `allKeysContainedIn(keys)`（`SimpleContextKeyChangeEvent` / `ArrayContextKeyChangeEvent`）。
- `IContextKeyService` 另有 `bufferChangeEvents(callback)`。

**【已核实】关键核实点（对转述的确认）**：`KeybindingResolver` 与 `abstractKeybindingService.ts` 中**均无** `onDidChangeContext` 订阅（源码检索为 0 命中）。resolver 对每条键位只按**第一个 chord** 建索引：`_map: Map<1st chord's keypress, ResolvedKeybindingItem[]>`（`_addKeyPress(k.chords[0], k)`）。每次 keydown 时现算 `when`。

**【已核实】所谓「倒排」的真实使用者**：`platform/actions/common/menuService.ts`。`MenuInfoSnapshot` 预计算 `structureContextKeys` / `preconditionContextKeys` / `toggledContextKeys` 三套键集合；`onDidChangeContext` 回调里用 `e.affectsSome(this._menuInfo.structureContextKeys)` 等做变更过滤并 `fire`。**精确表述**：这是「每个消费方持有自己的键集合 + 订阅变更时用 `affectsSome` 过滤」，并非一张全局 `上下文键 → 规则` 的倒排索引；真正叫「倒排」的只有键位侧按**第一个 chord** 的 `_map`（按键倒排，与上下文键无关）。

### 1.4 独占裁决

**【已核实】** `keybindingResolver.ts:_findCommand`：对候选数组**从末尾往前**遍历，`!_contextMatchesRules(...)` 即 `continue`（跳过而非中止），第一个命中即返回 → 等价于**有序数组的 last-match-wins**。`_contextMatchesRules` 对 `when` 为空返回 `true`。

**【已核实】** `isDefault` **不参与裁决**：只在 `handleRemovals`（处理 `-command` 移除规则）与诊断字符串 `printSourceExplanation` 中使用。

**【已核实】** 官方文档同述（`https://code.visualstudio.com/docs/configure/keybindings`）：「Rules are evaluated from **bottom** to **top**；first match accepted；no more rules processed；`keybindings.json` appended at the bottom thus overwrite defaults」。

### 1.5 chords 与派发

**【已核实】** `resolve(context, currentChords, keypress)` 返回三态 `ResultKind`：`NoMatchingKb` / `MoreChordsNeeded` / `KbFound`。

**【已核实】** 多击超时：`abstractKeybindingService.ts:_scheduleLeaveChordMode` 以 `IntervalTimer` 每 500ms 检查，`>5000ms` 离开 chord 模式。单修饰键（如 `shift shift`）走 keyup：`keybindingService.ts` 注册 `EventType.KEY_UP` → `_singleModifierDispatch`，首次 keyup 存起并设 300ms 清除定时器，第二次同键 keyup 才派发。

**【已核实】** 派发链：`window` 的 `KEY_DOWN` → `new StandardKeyboardEvent(e)` → `_dispatch` → `_doDispatch` → resolver 解析 → `commandService.executeCommand(...)`。**仅当** `_doDispatch` 返回 `shouldPreventDefault === true` 时才 `keyEvent.preventDefault()`；`shouldPreventDefault` 在 `KbFound && !isBubble`、`MoreChordsNeeded`、以及 chord 模式下命中空命令时为真。

**【已核实】没有 `stopPropagation`**：`workbench/services/keybinding/browser/keybindingService.ts` 中该符号检索为 0。

**【已核实】** `bubble` 判定在 `platform/keybinding/common/resolvedKeybindingItem.ts:ResolvedKeybindingItem`：`this.bubble = command.charCodeAt(0) === CharCode.Caret`（`^`），随后 `command = command.substr(1)`。即命令名以 `^` 开头 = `bubble`（命中后不 `preventDefault`）。官方文档「Running multiple commands」亦表明一个键位可经 `runCommands` 顺序执行多个命令。

### 1.6 冲突诊断

**【已核实】** 官方**只**提供两类人工诊断：

- 键位编辑器右键 **Show Same Keybindings**（`workbench/contrib/preferences/browser/keybindingsEditor.ts:createShowConflictsAction` → `showSimilarKeybindings`）——按同一 `key` 分组查看。
- **Developer: Toggle Keyboard Shortcuts Troubleshooting**：打开 `[KeybindingService]` 日志，可看到「From N keybinding entries, matched <command>, when: ..., source: ...」。

**【已核实】** `validateWhenClauses` 只校验**语法**。**找不到**官方对「两条 `when` 语义冲突」的自动检查器。

**【推断】** 默认不主动告警：文档只提供手动查看；相关增强请求参见下方 §5 的 issue 说明。

---

## 2. 可迁移原语与关键判断

**【已核实】** 脱开 VS Code，这套实现可归纳为四个原语：

1. 声明式规则表 + 谓词表达式语言（`when`）。
2. 扁平上下文存储 + 变更通知（`Record<string, any>` + `onDidChangeContext`；倒排为可选）。
3. 优先级 / 权重（内置权重枚举 `KeybindingWeight`：`EditorCore=0` … `ExternalExtension=400`）。
4. 独占裁决（last-match-wins，唯一赢家）。

**【已核实/推断】关键判断：「唯一赢家」是解析层性质，不是传播层性质。**

- 已核实：不 `stopPropagation`；命中后命令内部仍可再跑多个命令（`runCommands`）；`^` 前缀让事件可继续下沉（不 `preventDefault`）。
- 【推断】因此「DOM 冒泡类比」只部分成立：键盘事件并未被真正「截断」，只是**这一次按键的解释权**被唯一确定。

---

## 3. 边界

- **快捷键模型处理瞬态事件**：无生命周期 / 清除 / 认领语义；`chord` 模式、单修饰键也只是时间窗口内的瞬态状态。
- **VS Code 自己就分工**：用户通知走 `platform/notification/common/notification.ts:INotificationService`，**不走**键位解析器。已核实 `INotification` 带 `severity`（Info/Warning/Error）、`source`、`actions`、`id`（用于**去重**判断）；状态消息另有 `hideAfter`。
- **已知痛点（已核实 issue 存在）**：
  - `when` 难写：#78782「Keybindings: provide some guidance on when-clause support」（closed not_planned，被判重复 #116855）。
  - 上下文键在焦点切换下取值错误：#53253「Keybinding context keys seem to be ignored when viewlets and panels are focused」（closed completed；讨论指向「用 `createScoped(domNode)` 让事件目标自己决定上下文」）。
  - 新默认键位悄悄覆盖既有键位、无提示：#271214（closed duplicate；是具体聊天键位的冲突报告，**不是**「自动冲突检测缺失」的提案）。
- **上下文隐式全局、无显式作用域**：`Context` 是全局根 + 父链，键值本身不带「归属声明」。

---

## 4. 最小核心三件（给我们这种小项目）

1. **谓词上下文 + 扁平存储**：起步只要 `key === value` / 真值两种判定，不造完整语法树。
2. **单一裁决器 + 确定性顺序 + 唯一赢家**：先别引入 `weight` 数值。
3. **上下文变更通知**：倒排索引先不做（VS Code 键位侧也没做）。

**明确不要借**：`bubble` / `preventDefault` 语义、chords 多击、单修饰键、scoped 上下文继承、扩展点分层权重、`systemWide`。

---

## 5. 源码与文档定位

源码（`microsoft/vscode` `main`）：

- `src/vs/platform/keybinding/common/keybindingResolver.ts`：`KeybindingResolver`、`ResultKind`、`_findCommand`、`_map`。
- `src/vs/platform/keybinding/common/keybindingsRegistry.ts`：`KeybindingsRegistry`、`sorter`、`KeybindingWeight`。
- `src/vs/platform/keybinding/common/abstractKeybindingService.ts`：`_dispatch`、`_doDispatch`、`_singleModifierDispatch`、`_scheduleLeaveChordMode`。
- `src/vs/platform/keybinding/common/resolvedKeybindingItem.ts`：`ResolvedKeybindingItem`（`bubble` / `isDefault` / `systemWide`）。
- `src/vs/workbench/services/keybinding/browser/keybindingService.ts`：`_getResolver`、`window KEY_DOWN` 监听、`preventDefault`。
- `src/vs/platform/contextkey/common/contextkey.ts`：`ContextKeyExprType`、`ContextKeyExpr.deserialize`、`Parser`、`validateWhenClauses`。
- `src/vs/platform/contextkey/browser/contextKeyService.ts`：`Context`、`createScoped`、`createOverlay`、`onDidChangeContext`、`affectsSome`。
- `src/vs/platform/actions/common/menuService.ts`：`_menuInfo` 键集合 + `affectsSome` 过滤。
- `src/vs/workbench/contrib/preferences/browser/keybindingsEditor.ts`：`createShowConflictsAction`。
- `src/vs/platform/notification/common/notification.ts`：`INotificationService`、`INotification`。

官方文档：

- when clause contexts：`https://code.visualstudio.com/api/references/when-clause-contexts`
- 键位用户文档（注意已 301 迁移）：`https://code.visualstudio.com/docs/configure/keybindings`（旧 `docs/getstarted/keybindings` 重定向至此）
- 扩展贡献点 `contributes.keybindings`：`https://code.visualstudio.com/api/references/contribution-points`（**本轮未逐字抓取该锚点，仅从 Search 与已知结构引用，标为未核实**）

---

## 6. 对本项目的映射

> 面向 `步骤/10` 的 `Q8`（路由引擎形状）/ `Q9`（共享哪一层）/ `Q2`（转发路径）/ `Q3`（归属声明）。

### 对 Q8：路由引擎形状

**【已核实】可借**：「有序规则表 + 谓词 + 独占裁决（谓词为假则跳过、后定义者赢）」确为 VS Code 的实现与文档双重事实（`_findCommand` 逆序遍历 + 官方 bottom-to-top）。L1 的 Escape / 右键「优先级从高到低、第一条满足即生效」就是同一形状。→ **直接采用该形状**。

**不要借 `weight`**：VS Code 的权重是为「内置/扩展/用户」多方声明分层而设；本项目只有单一开发者，声明来源少，用「声明顺序 = 优先级」即可，后定义者赢。

### 对 Q9：两者共享哪一层

**【已核实/推断】结论支持「共享路由层、生命周期各自独立」**：

- 已核实共享面：`contextkey.ts` 的谓词与扁平上下文被键位与菜单**共同**使用；`onDidChangeContext` + `affectsSome` 是通用变更原语。
- 已核实独立面：通知不走键位解析器（`INotificationService` 自持 severity / hideAfter / id 去重）。错误消息是**持久状态**，其「何时消失 / 跨展示面去重」全在路由模型之外。
- 【推断】故本项目可让**意图事件**与**错误消息**共享「有序规则表 + 谓词 + 独占裁决」这一层，而各自的创建/清除/生命周期**不进该层**。

### 对 Q2：转发路径

**【已核实】可借「单一漏斗」**：VS Code 是 `window keydown → _dispatch → _doDispatch → resolver.resolve → executeCommand` 单条链，裁决与派发集中。本项目五条转发路径应收敛为「产生点 → 单一裁决/写入站」。

**【已核实】不要把错误通道也塞进同一漏斗**：VS Code 自身把通知分出去。故 Q2 的「收敛为一条」应理解为**收敛到统一的消息形状 + 统一写入站**，而不是让错误消息走快捷键解析器。

### 对 Q3：归属声明

**【已核实/推断】VS Code 的归属靠 `when` 谓词 + 隐式全局上下文（全局根 + 父链）**；其已知代价是「上下文隐式全局、无显式作用域」（#53253）。本项目的 `targetType` / `targetId` 是**更显式**的 scope 级原语，恰好补上 VS Code 的短板。

- **推断建议**：以「谓词（如 `inPreview` / `toolActivated`）+ 显式 scope（`targetType` / `targetId`）」共同声明归属；不要照搬 `createScoped` 的 DOM 父链继承。
- **推断**：`claimedBy` 这类新字段非必需——谓词足以表达「谁承接」，scope 足以表达「承接哪一条消息」。

### 借 / 不借一览

- 可借：有序规则表、最小谓词判定、扁平上下文存储、单一漏斗、独占裁决、确定性顺序。
- 不可借（VS Code 的规模取舍，本量级不需要）：`weight` 数值、chords、单修饰键、`bubble` / `preventDefault`、scoped 上下文继承、扩展点分层、`systemWide`。

---

## 7. 勘误与无法核实项

1. **排序细节补正**：`defaults` 的排序器是 `weight1` 升序 → `command` 字典序 → `weight2`；排序在 `KeybindingsRegistry.getDefaultKeybindings()` 而非 resolver；用户键位不排序、直接 append。
2. **「倒排」补正**：resolver 无上下文键倒排；其 `_map` 是按**第一个 chord** 的按键索引。menuService 是「每消费方持键集合 + `affectsSome` 过滤」，不宜称为全局倒排索引。
3. **冲突 issue 引用纠正**：#271214 是**具体聊天键位冲突**报告（closed duplicate），非「自动冲突检测缺失」的提案；「默认不告警」的证据应表述为文档只提供手动查看 + 未采纳的增强请求，而非该 issue 本身。
4. **#53253 定性纠正**：它更像「焦点切换下上下文键取值错误 / scoped 上下文服务」问题，而非严格的「上下文更新与按键竞态」。
5. **文档 URL 变更**：`docs/getstarted/keybindings` 已 301 到 `docs/configure/keybindings`。
6. **未核实**：`contributes.keybindings` 的具体锚点本轮未逐字抓取；官方对「语义冲突」自动检查器**找不到**，故「没有」为已验证的否定。
