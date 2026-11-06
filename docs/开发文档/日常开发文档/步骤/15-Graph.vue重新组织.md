# 15-Graph.vue 重新组织

> 目标：消除 `views/Graph.vue` 中与 `input/` 相关的抽象不一致——同一份输入通路里，有的对象由视图创建并持有，有的藏在模块单例里，有的在 `onMounted` 里临时接线。
>
> 本文档只规划「输入通路的组织」这一主题；视图的其他职责（启动编排、渲染挂载、图同步、视口请求、键盘、UI 状态）不在范围内。

---

## 1. 输入通路组合 ⏳

### 目标

完成后 `Graph.vue` 满足：

- **视图不再出现 `input/` 的创建与清理**：没有 `createDispatcher`、`attachEventCapturer`、`attachFlashFeedback`、`useInputState` 这些调用。
- **四个对象由同一个组合式对象管理**：输入状态（只清零）、捕获者、分派器、反馈。
- **视图只调用两个动作**：挂载时 `mount()`，卸载时 `dispose()`；不持有其内部对象。
- **其余职责保持原样**：启动编排、`renderer.mount`、viewport 与全局表注入、图同步、视口请求、键盘监听、UI 状态都不动。

### 1.1 边界

**进入组合对象**：

```text
输入状态    单例，只在挂载时清零（修饰键、命中）
捕获者      attach / detach
分派器      创建；依赖 activeBindings 与拒绝上报
反馈        attach / detach
```

**留在 `Graph.vue`**：

```text
启动编排            注册图谱 → 校验 → 加载根图 → 注册工具
渲染挂载            renderer.mount
相机与全局绑定表    viewport 创建、setGlobalBindings
图同步              graphView → syncFromGraphData
视口请求            canvasFocus 的定位 / 复位
键盘监听            现有 window keydown 处理
UI 状态             通知 / 错误面板 / 保存提示
```

判据：**`Graph.vue` 的脚本里不再出现 `input/` 的任何导入与对象创建**；只保留一个组合对象的调用。

### 1.2 形态

组合对象接收三个依赖，暴露两个动作：

```text
useInputWiring({ container, resolveHit, activeBindings })
    → { mount(), dispose() }
```

- `container`：画布容器的取值函数，挂载后才可用。
- `resolveHit`：渲染层的命中查询，由视图从 `renderer` 取出。
- `activeBindings`：工具中介者的激活绑定查询，由视图从 `mediator` 取出。

分派器、捕获者、反馈都在组合对象内部创建；`dispatch` 不对外暴露，只有捕获者使用。

### 1.3 生命周期

- **创建**：setup 期调用，不依赖 `watch`，因此不要求 composable 形态。
- **挂载**：清零输入状态 → 注册反馈 → 挂载捕获者。顺序固定在这里，视图不需要知道。
- **释放**：捕获者解绑 → 反馈注销。幂等，重复调用安全。

`input_state` 不销毁，只清零；它是应用级事实。

### 1.4 拒绝上报

分派器需要拒绝出口。它由组合对象内部提供（开发者通道），不再像现在这样由 `Graph.vue` 定义函数再传回去。

难度：
- 不确定度：低（只做对象搬家与顺序固定）
- 算法实现复杂度：无
- 工作量：小

### 影响范围

```text
新增
  frontend/src/views/input_wiring.ts     输入通路的创建 / 挂载 / 释放

修改
  frontend/src/views/Graph.vue            删除 input/ 的导入与对象创建，改为调用组合对象

不动
  frontend/src/input/**                   输入层本身不拆分
  frontend/src/feature-tools/**           全局绑定表与相机能力仍由视图注入
  frontend/src/cytoscape/**               只被调用
  frontend/src/graph/**                   启动编排仍留在视图
```

### 决策项

**已确定决策**：

- 只收 `input/` 通路，不收启动编排、渲染挂载、图同步、视口请求与键盘监听。
- `viewport` 与全局绑定表**不进入**组合对象：它们是相机能力与工具层的产物，只借用同一挂载时机。
- 组合对象放 `views/`，不放 `composables/`：它只服务这一个视图，且需要知道画布容器的挂载时机。
- `input_state` 由组合对象内部获取，不向外暴露；挂载时清零，不销毁。
- 拒绝上报由组合对象内部提供，视图不再定义后回传。
- 组合对象只暴露 `mount` / `dispose`，不暴露分派器或捕获者。
