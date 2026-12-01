/**
 * 节点预览：回答"在某个位置加一个节点，图会变成什么样，会不会碰撞？"
 *
 * @remarks
 * 服务 add_node 工具。克隆当前图用 applyBatch 模拟执行，不修改真实图。
 */

import { applyBatch, generateNodeId, hasCollisionAt } from '@my-project/graph-engine'

import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'

import type { AddNodeOperation, GraphData, NodeId, NodePosition } from '@my-project/graph-engine'

/**
 * 模拟在 position 添加一个 kind 节点，返回预览图与碰撞判定。
 *
 * @remarks
 * 预览节点是占位形态（空 label / 空 summary / degree 0），仅用于渲染层半透明展示
 * 与碰撞探测，不进入真实图。空 label / 位置重叠属语义族，不在 applyBatch 必经校验内，
 * 故占位预览可直接过管线；碰撞判定由 hasCollisionAt 独立承担。
 *
 * @param graph - 操作前的 GraphData 快照。入参不被修改（structuredClone 克隆隔离）
 * @param position - 待添加节点的模型坐标
 * @param kind - 'real' 实节点 / 'virtual' 虚节点
 * @returns previewGraph（valid 为 false 时等于 clone）、valid（false 时 collides 恒为 false）、
 * collides（新节点与任一已有节点是否碰撞）、nodeId（预览节点 ID，渲染层据此施加 class 高亮）。
 */
export function previewAddNode(
    graph: GraphData,
    position: NodePosition,
    kind: 'real' | 'virtual',
): {
    previewGraph: GraphData
    valid: boolean
    collides: boolean
    nodeId: NodeId
} {
    const clone = structuredClone(graph)

    const nodeId = generateNodeId()

    const addNodeOp: AddNodeOperation = {
        type: 'add_node',
        node: {
            role: 'knowledge',
            id: nodeId,
            graphId: clone.id,
            kind,
            label: '',
            summary: '',
            degree: 0,
            position,
        },
    }

    const result = applyBatch(clone, [addNodeOp], {
        executedAt: new Date().toISOString(),
    })

    if (result.validation.valid === false) {
        return { previewGraph: clone, valid: false, collides: false, nodeId }
    }

    const previewGraph = result.graph
    const collides = hasCollisionAt(nodeId, position, previewGraph.nodes, computeNodeRadiusOverrides(previewGraph))

    return { previewGraph, valid: true, collides, nodeId }
}
