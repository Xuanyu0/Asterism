> 上级入口：项目根目录的项目级 `AGENTS.md`；本文件只写本目录特有规则

## 介质层契约

`medium/` 下两个介质适配器（`local_storage` / `indexed_db`）共用：

- 只搬运字符串，不解析内容、不认识数据类别。
- 介质异常在本层翻译成结果 reason，上层只见判别联合，不感知 DOMException。
- 写入异常归类为 reason 且不静默吞错；各介质的分类细节（如配额溢出的旧 code 兼容）写在各自 `classifyWriteError` 的 TSDoc 里。
