/**
 * persistence/ 公开面：本层唯一入口。
 *
 * @remarks
 * 调用方读写持久化数据只经此处，不直接触碰 categories/ 与 medium/。
 * 公开面收拢各消费方必需项（当前：图数据链路 + 视图状态）。
 */

export { commitGraphs } from './coordination/commit_graphs'
export { exportGraphs, importGraphs, isSupportedExportEnvelope } from './coordination/import_export_graphs'

export { loadGraph, listGraphIds, listRootGraphIds } from './categories/graph_data'
export {
    saveLastActiveRootId,
    loadLastActiveRootId,
    clearLastActiveRootId,
    saveNavCardPosition,
    loadNavCardPosition,
} from './categories/view_state'

export type { GraphExportEnvelope, GraphExportFormatVersion } from './coordination/import_export_graphs'
export type { ReadResult } from './categories/graph_data'
export type { WriteFailureReason, WriteResult } from './medium/local_storage'
