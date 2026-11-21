/**
 * 批量提交入口：一次接收"新增 / 更新哪些图 + 删除哪些图"。
 *
 * @remarks
 * 原子性：整批 upserts / deletes 经介质单事务写入（IndexedDB 事务保证），
 * 不产生"半写态"：已写条目留在磁盘、既非旧状态也非新状态。
 *
 * 当前只含图数据一支。
 */

import type { GraphData, GraphId } from '@my-project/graph-engine'

import { createGraphStorageKey, serializeGraphs } from '../categories/graph_data'
import { writeBatchAtomically } from '../medium/indexed_db'

import type { WriteResult } from '../medium/local_storage'

/**
 * 一次图数据变更的形状（层内类型，不导出出 persistence/）。
 */
export interface GraphDataChange {
    /** 新增或更新的图（同 id 覆盖）。 */
    upserts: GraphData[]

    /** 要删除的图 id；对应图不存在不是错误。 */
    deletes: GraphId[]
}

/**
 * 提交一次图数据变更。
 *
 * @remarks
 * 先全量序列化，再在单次介质事务内完成全部 put 与 delete；
 * 删除键由类别层的键方案翻译（见 createGraphStorageKey）。
 *
 * @param change - 本次的 upserts 与 deletes
 * @returns 事务提交 `{ ok: true }`；否则该批次的首个失败 reason。
 */
export async function commitGraphs(change: GraphDataChange): Promise<WriteResult> {
    const writes = serializeGraphs(change.upserts)
    const removes = change.deletes.map(createGraphStorageKey)

    return writeBatchAtomically(writes, removes)
}
