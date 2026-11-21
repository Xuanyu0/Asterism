/**
 * 计算当前图全部节点的外接圆半径覆盖表，供 move_node.ts 与 operation_controller.ts 共用。
 *
 * @remarks
 * 半径公式由引擎 computeNodeRadius 单一维护，本模块只负责遍历节点生成覆盖表。
 */

import type { GraphData, NodeRadiusMap } from '@my-project/graph-engine'

import { computeNodeRadius, DEFAULT_LAYOUT_PARAMETERS } from '@my-project/graph-engine'

/**
 * 计算当前图全部节点的外接圆半径覆盖表。
 *
 * @param graphView - 当前图的 GraphData 实例
 * @returns 节点 id → 半径的覆盖表
 */
export function computeNodeRadiusOverrides(graphView: GraphData): NodeRadiusMap {
    const overrides: NodeRadiusMap = new Map()

    for (const node of graphView.nodes) {
        overrides.set(node.id, computeNodeRadius(node.degree, DEFAULT_LAYOUT_PARAMETERS.unitDistance))
    }

    return overrides
}
