/**
 * 连边预览：回答"加一条边，图会变成什么样，两端点会不会碰撞？"
 *
 * @remarks
 * 服务 add_edge 工具。克隆当前图用 applyBatch 模拟执行，不修改真实图。
 */

import { applyBatch, generateEdgeId, hasCollisionAt } from '@my-project/graph-engine'

import type { AddEdgeOperation, GraphData, NodeId } from '@my-project/graph-engine'

/**
 * 模拟添加一条从 sourceId 到 targetId 的边，返回预览图与两端点碰撞判定。
 *
 * @remarks
 * 预览图的 source/target degree 已 +1，碰撞判定在加边后的图上进行。
 * valid 为 true 时调用方应渲染 previewGraph；false 时保持现状（碰撞布尔一律为 false）。
 *
 * @param graph - 操作前的 GraphData 快照。入参不被修改（structuredClone 克隆隔离）
 * @param edge - 待添加边的描述（sourceId / targetId / kind / direction）
 * @returns previewGraph（valid 为 false 时等于 clone）、valid、
 * sourceCollides / targetCollides（加边后半径增大是否与任一节点碰撞，含彼此）。
 */
export function previewAddEdge(
    graph: GraphData,
    edge: {
        sourceId: NodeId
        targetId: NodeId
        kind: 'real' | 'virtual'
        direction: 'directed' | 'undirected'
    },
): {
    previewGraph: GraphData
    valid: boolean
    sourceCollides: boolean
    targetCollides: boolean
} {
    const clone = structuredClone(graph)

    const addEdgeOp: AddEdgeOperation = {
        type: 'add_edge',
        edge: {
            id: generateEdgeId(),
            graphId: clone.id,
            source: edge.sourceId,
            target: edge.targetId,
            kind: edge.kind,
            direction: edge.direction,
            label: '',
        },
    }

    const result = applyBatch(clone, [addEdgeOp], {
        executedAt: new Date().toISOString(),
    })

    if (result.validation.valid === false) {
        return {
            previewGraph: clone,
            valid: false,
            sourceCollides: false,
            targetCollides: false,
        }
    }

    const previewGraph = result.graph
    const source = previewGraph.nodes.find((node) => node.id === edge.sourceId)
    const target = previewGraph.nodes.find((node) => node.id === edge.targetId)

    const sourceCollides = source?.position
        ? hasCollisionAt(edge.sourceId, source.position, previewGraph.nodes, new Map())
        : false

    const targetCollides = target?.position
        ? hasCollisionAt(edge.targetId, target.position, previewGraph.nodes, new Map())
        : false

    return { previewGraph, valid: true, sourceCollides, targetCollides }
}
