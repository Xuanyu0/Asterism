# 前端开发约定

## 画布与视口等大

图谱画布容器（`views/Graph.vue` 的 `ref="cyContainer"`）铺满视口并贴文档原点。以下等价关系成立：

| 量 | 相等对象 |
| --- | --- |
| 画布容器尺寸 | 视口尺寸（根节点 `h-screen w-screen` + 容器 `h-full w-full`） |
| 画布容器左上角 | 文档原点 (0, 0)，`getBoundingClientRect().left / top` 恒为 0 |
| 渲染坐标（容器局部像素） | 视口坐标（DOM `clientX` / `clientY`） |

- 画布上的 UI 因此可直接用渲染坐标做 `position: fixed` 定位，无需补容器偏移；`feature-tools/ui/binding-ui/feedback/` 下的锚定指针反馈（`pointer_feedback.ts`）与锚定画布反馈（`canvas_feedback.ts`）、以及公式标签浮层（`cytoscape/label_overlay.ts`）依赖这一条。
- 根节点若出现侧栏、顶栏或其他占位，画布不再与视口等大且同原点，上述等号全部失效，所有“直接用”的位置都要补换算。
