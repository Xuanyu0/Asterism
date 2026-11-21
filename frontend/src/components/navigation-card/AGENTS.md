> 上级入口：上级目录 `components/AGENTS.md`；本文件只写本目录特有规则

## 弹窗（遮罩卡片）契约

`GraphExportDialog` 与 `GraphImportDialog` 同构，共用以下规则：

- 受控弹窗：显隐由父组件 `NavigationPanel` 经 `visible` 持有，弹窗只上报事件，不自持显隐状态。
- 挂载与层级：经 Teleport 挂到 body（导航卡片带 backdrop-filter，会成为 fixed 后代的包含块，留在组件树内会相对卡片而非视口定位）；遮罩 fixed 全屏，z-index 1000，高于既有最高浮层（导航卡片与模式选择器 999，通知面板 998）。
- 事件拦截：遮罩上停止 pointerdown 与 keydown.esc 冒泡。导航卡片的文档级监听把“卡片外点击”和 Escape 都解释为关闭面板，不拦截会让弹窗随面板一起卸载。
- 点遮罩空白处关闭（`click.self`），卡片内点击不受影响。
- contextmenu 抑制与 Graph.vue 根容器一致（Teleport 后不在其子树内，需就地补一份）。
- 弹窗卡片打开时聚焦，键盘操作起点落在弹窗内（Tab 从弹窗内继续）。
- CSS 惯例：分区标签与 `NavigationPanel` 的 `.panel-section-label` 同规格；出入场为遮罩淡入淡出、卡片轻微上浮。
