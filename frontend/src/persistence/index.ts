/**
 * persistence/ 公开面：本层唯一入口。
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
export { saveRenderHintDismissed, loadRenderHintDismissed } from './categories/ui_state'

export type { GraphExportEnvelope, GraphExportFormatVersion } from './coordination/import_export_graphs'
export type { ReadResult } from './categories/graph_data'
export type { WriteFailureReason, WriteResult } from './medium/local_storage'
