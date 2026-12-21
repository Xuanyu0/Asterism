/**
 * 移动预览：回答“把节点移到某处，图会变成什么样，会不会碰撞？”。
 *
 * @remarks
 * 服务 move 工具。克隆当前图用 applyBatch 模拟执行，不修改真实图；
 * 本模块只表达操作后的图数据与碰撞判定，不表达执行过程中的动画。
 */

import { applyBatch, moveNode } from '@my-project/graph-engine'

import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { hasErrors } from '@/graph/utils/issue_guard'

import type { GraphData, NodeId, NodePosition } from '@my-project/graph-engine'

/**
 * 模拟将 nodeId 节点移动到 desiredPosition，返回预览图与碰撞判定。
 *
 * @remarks
 * move 工具拖动预览的基础：预览图节点位置已更新，边宽由 mapper 按新位置重算；
 * 调用方须在投影前同步声明预览图尺寸，否则会被已提交图的尺寸声明覆盖。
 * collides 为 true 时调用方应渲染 previewGraph 并声明碰撞警示。moveNode 的 operations 恒生成
 * （碰撞不阻止操作生成），applyBatch 恒 valid，故本函数不需要 valid 字段。
 *
 * @param graph - 操作前的 GraphData 快照。入参不被修改（structuredClone 克隆隔离）
 * @param nodeId - 待移动节点 ID
 * @param desiredPosition - 目标模型坐标
 * @returns previewGraph 与 collides（移动后是否碰撞）。
 */
export function previewMoveNode(
    graph: GraphData,
    nodeId: NodeId,
    desiredPosition: NodePosition,
): { previewGraph: GraphData; collides: boolean } {
    return previewMoveNodeStep(structuredClone(graph), nodeId, desiredPosition)
}

/**
 * 在调用方持续复用的工作图上施加一次移动，返回新图与碰撞判定。
 *
 * @remarks
 * 与 previewMoveNode 同一条管线（moveNode 产出操作 → applyBatch 施加）；
 * 差别是入参图会被调用方复用（逐帧模拟时只克隆一次），因此本函数不做克隆，也不修改入参。
 *
 * @param graph - 可被持续复用的工作图
 * @param nodeId - 待移动节点 ID
 * @param desiredPosition - 目标模型坐标
 * @returns previewGraph 与 collides（移动后是否碰撞）
 */
export function previewMoveNodeStep(
    graph: GraphData,
    nodeId: NodeId,
    desiredPosition: NodePosition,
): { previewGraph: GraphData; collides: boolean } {
    const result = moveNode({
        nodeId,
        desiredPosition,
        allNodes: graph.nodes,
        nodeRadiusOverrides: computeNodeRadiusOverrides(graph),
    })

    const preview = applyBatch(graph, result.operations, {
        executedAt: new Date().toISOString(),
    })

    return { previewGraph: preview.graph, collides: hasErrors(result.issues) }
}
