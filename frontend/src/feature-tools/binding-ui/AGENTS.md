> 上级入口：项目根目录的项目级 `AGENTS.md`；本文件只写本目录特有规则

## 浮动 UI 定位契约

指针旁的浮动 UI（`hint/` 徽标与 `feedback/` 反馈）共用：

- 定位一律走 transform：left / top 固定为零，位置变化只写 transform，避免每帧触发布局。
- 同坐标跳过写入；transform 只走合成、不触发布局。
- 位置输入是渲染坐标，可直接作 fixed 视口坐标用（依据 `frontend/src/AGENTS.md`「画布与视口等大」）。
