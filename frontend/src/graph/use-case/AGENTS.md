> 上级入口：项目根目录的项目级 `AGENTS.md`；本文件只写本目录特有规则

## 单例惯例

本目录的组合式函数一律是模块级懒单例：首次调用创建，后续调用返回同一实例（`useNavigation` / `useGraphOperation` / `useGraphExport` / `useGraphImport` 同风格）。单例持有的是编排入口，不持有图数据状态。
