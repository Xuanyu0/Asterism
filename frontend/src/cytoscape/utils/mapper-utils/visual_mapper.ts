/**
 * GraphData 逻辑属性到视觉渲染属性的纯计算函数。
 *
 * @remarks
 * 计算公式见 docs/设计/ 相关文档。
 */

import { computeNodeRadius, DEFAULT_LAYOUT_PARAMETERS } from '@my-project/graph-engine'

import type { NodeId, NodePosition } from '@my-project/graph-engine'

/**
 * 计算节点渲染直径（由引擎半径派生）。
 */
export function computeNodeDiameter(degree: number): number {
    return Math.round(2 * computeNodeRadius(degree, DEFAULT_LAYOUT_PARAMETERS.unitDistance))
}

/**
 * 计算节点推荐字号。
 */
export function computeFontSize(degree: number): number {
    const scale = Math.sqrt(1 + degree)
    return Math.round((DEFAULT_LAYOUT_PARAMETERS.unitDistance / 4) * scale)
}

/**
 * 计算边渲染宽度。
 */
export function computeEdgeWidth(srcMass: number, tgtMass: number, dist: number): number {
    const k = 4 * DEFAULT_LAYOUT_PARAMETERS.unitDistance
    if (dist <= 0) return 2
    const edgeWidth = Math.round((k * srcMass * tgtMass) / dist)
    return Math.max(1, Math.min(8, edgeWidth))
}

/**
 * 构建节点质量查找表（mass = 1 + degree），供 computeEdgeWidth 调用。
 */
export function buildNodeMassLookup(
    nodes: { id: NodeId; degree: number; position?: NodePosition }[],
): Map<NodeId, { mass: number; position?: NodePosition }> {
    const lookup = new Map<NodeId, { mass: number; position?: NodePosition }>()
    for (const node of nodes) {
        lookup.set(node.id, {
            mass: 1 + node.degree,
            position: node.position,
        })
    }
    return lookup
}

/**
 * 计算两端节点之间的欧几里得距离。
 *
 * @returns 任一节点无 position 时为 0
 */
export function calcEdgeDistance(
    src: { position?: NodePosition } | undefined,
    tgt: { position?: NodePosition } | undefined,
): number {
    if (!src?.position || !tgt?.position) return 0
    const dx = tgt.position.x - src.position.x
    const dy = tgt.position.y - src.position.y
    return Math.sqrt(dx * dx + dy * dy)
}
