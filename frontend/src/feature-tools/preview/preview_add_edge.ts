/**
 * 连边预览：回答"加一条边，图会变成什么样，两端点会不会碰撞？"
 *
 * @remarks
 * 服务 add_edge 工具。克隆当前图用 applyBatch 模拟执行，不修改真实图。
 * 生长预览把目标换成完全透明的临时端点，供调用方渲染一次后做端点位置动画。
 */

import { applyBatch, generateEdgeId, hasCollisionAt } from '@my-project/graph-engine'

import type { AddEdgeOperation, GraphData, NodeId, NodePosition } from '@my-project/graph-engine'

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
 * sourceCollides / targetCollides（加边后半径增大是否与任一节点碰撞，含彼此）、
 * edgeId（本次模拟新增边的 id，供生长预览改写端点）。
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
    edgeId: string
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
            edgeId: addEdgeOp.edge.id,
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

    return { previewGraph, valid: true, sourceCollides, targetCollides, edgeId: addEdgeOp.edge.id }
}

/** 生长预览里透明临时端点的节点 id；同一时刻只有一个加边预览。 */
const ADD_EDGE_GROWTH_ENDPOINT_ID = '__add-edge-preview-end' as NodeId

/** 加边生长预览：普通预览 + 端点动画所需的数据。 */
export interface AddEdgeGrowthPreview {
    previewGraph: GraphData
    valid: boolean
    sourceCollides: boolean
    targetCollides: boolean
    /** 透明临时端点的节点 id；无法动画时为 null。 */
    endpointId: NodeId | null
    /** 动画起点，出发节点的位置。 */
    from: NodePosition | null
    /** 动画终点，目标节点的位置。 */
    to: NodePosition | null
}

/**
 * 模拟加边并构造生长预览：把目标换成完全透明的临时端点，让预览边从出发节点伸向目标。
 *
 * @remarks
 * 预览图先按真实目标加边，再把新增边的 target 改写为临时端点；临时端点克隆自目标节点，
 * 尺寸与质量一致，因此边宽与端点裁剪与最终状态相同。调用方渲染一次后让端点从 from 动画到 to。
 *
 * @param graph - 操作前的 GraphData 快照。入参不被修改
 * @param edge - 待添加边的描述（sourceId / targetId / kind / direction）
 * @returns 普通预览的结果，外加临时端点与动画起止位置；valid 为 false 或缺少位置时端点相关字段为 null
 */
export function previewAddEdgeGrowth(
    graph: GraphData,
    edge: {
        sourceId: NodeId
        targetId: NodeId
        kind: 'real' | 'virtual'
        direction: 'directed' | 'undirected'
    },
): AddEdgeGrowthPreview {
    const result = previewAddEdge(graph, edge)
    const { previewGraph, valid, sourceCollides, targetCollides } = result
    const withoutGrowth = {
        previewGraph,
        valid,
        sourceCollides,
        targetCollides,
        endpointId: null,
        from: null,
        to: null,
    }

    if (valid === false) {
        return withoutGrowth
    }

    const source = previewGraph.nodes.find((node) => node.id === edge.sourceId)
    const target = previewGraph.nodes.find((node) => node.id === edge.targetId)
    const addedEdge = previewGraph.edges.find((item) => item.id === result.edgeId)
    if (!source?.position || !target?.position || !addedEdge) {
        return withoutGrowth
    }

    previewGraph.nodes.push({ ...structuredClone(target), id: ADD_EDGE_GROWTH_ENDPOINT_ID, label: '' })
    addedEdge.target = ADD_EDGE_GROWTH_ENDPOINT_ID

    return {
        previewGraph,
        valid,
        sourceCollides,
        targetCollides,
        endpointId: ADD_EDGE_GROWTH_ENDPOINT_ID,
        from: source.position,
        to: target.position,
    }
}
