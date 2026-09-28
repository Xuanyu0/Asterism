/**
 * 图级语义规则：按图元数据判定偏离 L1 强语义的违规。
 *
 * @remarks
 * 属语义族——违反后软件不崩、数据仍可渲染可持久化，故不驻必经校验入口；引擎只提供
 * 可复用纯函数，由调用方按需调用，义务在调用方（判据三段式见 invariants/check_invariants.ts）。
 */

import type { GraphId, GraphRegistry } from '../../../types/graph_data'
import type { ValidationIssue } from '../../../types/validation'

/**
 * 图空标题：title trim 后为空即违规。
 *
 * @param graphId - 目标图 id
 * @param title - 待判定标题原文（函数内部 trim）
 * @returns 为空时一条 EMPTY_TITLE error issue；否则空数组
 */
export function validateEmptyTitle(graphId: GraphId, title: string): ValidationIssue[] {
    if (title.trim() === '') {
        return [
            {
                severity: 'error',
                code: 'EMPTY_TITLE',
                message: '图名不能为空。',
                targetType: 'graph',
                targetId: graphId,
            },
        ]
    }

    return []
}

/**
 * 根图重名：注册表中存在另一 root 图与目标标题 trim 后相同即违规。
 *
 * @remarks
 * 只看 `kind === 'root'` 的图，且排除自身 id（改回当前标题不报重名）；
 * 子图不做唯一性校验——面包屑路径可区分。
 *
 * @param registry - 待判定注册表（只读）
 * @param graphId - 自身图 id（排除）
 * @param title - 待判定标题原文（函数内部 trim）
 * @returns 存在同名 root 图时一条 TITLE_DUPLICATE error issue；否则空数组
 */
export function validateDuplicateRootTitle(
    registry: GraphRegistry,
    graphId: GraphId,
    title: string,
): ValidationIssue[] {
    const trimmed = title.trim()

    for (const [id, graph] of registry) {
        if (id !== graphId && graph.kind === 'root' && graph.title.trim() === trimmed) {
            return [
                {
                    severity: 'error',
                    code: 'TITLE_DUPLICATE',
                    message: `图名与其他根图谱重复：${trimmed}`,
                    targetType: 'graph',
                    targetId: graphId,
                },
            ]
        }
    }

    return []
}
