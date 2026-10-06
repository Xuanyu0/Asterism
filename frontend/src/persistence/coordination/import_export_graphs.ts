/**
 * 图数据信封契约：导出组装与导入 upsert 双向，并持有格式版本号与格式判据。
 *
 * @remarks
 * 本模块只产出 / 消费数据对象，不直接触碰文件与 DOM（Blob / URL.createObjectURL / File 等）——
 * 可脱离浏览器测试的是文件 I/O 那一层。
 * 文件 I/O 是用例层职责（`graph/use-case/export_graphs.ts` 与 `import_graphs.ts`）。
 */

import type { GraphData, GraphId } from '@my-project/graph-engine'

import { loadGraph, type ReadResult } from '../categories/graph_data'
import { commitGraphs } from './commit_graphs'

import type { WriteResult } from '../medium/local_storage'

/**
 * 导出信封的格式版本号。
 *
 * @remarks
 * 单调递增整数。未来加入操作日志等字段时只追加可选字段，不改既有字段名与类型。
 */
export type GraphExportFormatVersion = 1

// 类型标注令版本号升级在此处立即编译报错：类型是唯一事实源，常量跟随它，避免多处字面量漏改
const GRAPH_EXPORT_FORMAT_VERSION: GraphExportFormatVersion = 1

/**
 * 图数据导出信封：一次导出落盘文件的完整内容。
 *
 * @remarks
 * 不含视图状态 —— 设备本地状态不随数据迁移。
 */
export interface GraphExportEnvelope {
    format: GraphExportFormatVersion
    graphs: GraphData[]
}

/**
 * 判断任意值是否为受支持的信封。
 *
 * @remarks
 * 只认信封外层契约（格式版本 + graphs 数组），**不深入校验 graphs 内元素形状** ——
 * 元素是否为合法 GraphData 归候选校验（validateRegistry）与后续注册负责；此处越权会把
 * 「信封判别」与「图数据校验」混成一件事。
 *
 * @param value - 反序列化后的任意值
 * @returns 满足 `{ format: 1, graphs: [...] }` 为 true，否则 false
 */
export function isSupportedExportEnvelope(value: unknown): value is GraphExportEnvelope {
    if (typeof value !== 'object' || value === null) return false

    const envelope = value as { format?: unknown; graphs?: unknown }
    return envelope.format === GRAPH_EXPORT_FORMAT_VERSION && Array.isArray(envelope.graphs)
}

/**
 * 按 id 集合组装导出信封。
 *
 * @remarks
 * 逐 id 经 `categories/graph_data` 读出，不绕过类别层；任一 id 读取失败即整体失败，
 * 不静默跳过 —— 缺图的导出是不完整副本，比失败更危险。
 * graphs 顺序与传入 ids 顺序一致（调用方以此保证根图在首）。
 *
 * @param ids - 要导出的图 id（通常为某图谱树的全部成员）
 * @returns 成功 `{ ok: true, value: { format: 1, graphs } }`；任一 id 的读取失败原因
 *          （missing / corrupted / unavailable）原样向上传递。
 */
export async function exportGraphs(ids: GraphId[]): Promise<ReadResult<GraphExportEnvelope>> {
    const graphs: GraphData[] = []

    for (const id of ids) {
        const result = await loadGraph(id)
        if (!result.ok) return result
        graphs.push(result.value)
    }

    return { ok: true, value: { format: GRAPH_EXPORT_FORMAT_VERSION, graphs } }
}

/**
 * 把信封内的图按 id upsert 入库（单事务）。
 *
 * @remarks
 * 委托既有 {@link commitGraphs} 完成写入：键方案与介质事务入口由协调层持有，
 * 本函数不直连介质、不自拼存储键，避免同一写入语义两处实现。同 id 覆盖，全成或全败。
 *
 * @param envelope - 已通过 {@link isSupportedExportEnvelope} 判别的信封
 * @returns 事务提交 `{ ok: true }`；否则该批次首个失败 reason（复用 WriteResult，不新增结果类型）
 */
export async function importGraphs(envelope: GraphExportEnvelope): Promise<WriteResult> {
    return commitGraphs({ upserts: envelope.graphs, deletes: [] })
}
