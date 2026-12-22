/**
 * 尺寸样式目标：把 GraphData 的视觉映射结果整理成可声明过渡的样式表。
 *
 * @remarks
 * 供工具层在调用 `syncFromGraphData` 前声明尺寸过渡；本模块只做纯计算，不触碰渲染实例。
 */

import { mapGraphDataToCyElements } from './cy_element_mapper'

import type { GraphData } from '@my-project/graph-engine'

/** 单个元素的目标样式：节点为宽高与字号，边为线宽。 */
export type ElementStyleTarget = Readonly<Record<string, number>>

/**
 * 按 GraphData 计算每个可渲染元素的尺寸目标样式。
 *
 * @remarks
 * 与 `syncFromGraphData` 使用同一份 mapper 输出，保证过渡目标与最终投影一致。
 *
 * @param graphData - 目标图数据
 * @returns 元素 id → 目标样式
 */
export function buildGraphDataSizeStyles(graphData: GraphData): Map<string, ElementStyleTarget> {
    const { nodes, edges } = mapGraphDataToCyElements(graphData, { renderLabels: false })
    const styles = new Map<string, ElementStyleTarget>()

    for (const node of nodes) {
        styles.set(node.data.id, {
            width: node.data.nodeDiameter,
            height: node.data.nodeDiameter,
            'font-size': node.data.fontSize,
        })
    }

    for (const edge of edges) {
        styles.set(edge.data.id, { width: edge.data.edgeWidth })
    }

    return styles
}
