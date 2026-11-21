/**
 * 知识图谱测试数据工厂：构造金牌 / 银牌测试图，供 Vitest 集成测试使用。
 */

import type {
    EdgeData,
    EdgeDirection,
    EdgeId,
    EdgeKind,
    GraphData,
    GraphId,
    GraphKind,
    NodeData,
    NodeId,
    NodePosition,
    NodeRole,
    RealNodeForm,
    ReferenceNodeKind,
} from '@my-project/graph-engine'

import { validateGraph } from '@my-project/graph-engine'
import { commitGraphs, loadGraph } from '@/persistence'

// ═══════════ 构造节点/边 ═══════════

/** 按覆盖项构造一个节点；缺省补齐 role / kind / label / degree 等常规字段。 */
export function createNode(overrides: {
    id: NodeId
    graphId: GraphId
    role?: NodeRole
    kind?: 'real' | 'virtual'
    referenceKind?: ReferenceNodeKind
    label?: string
    summary?: string
    form?: RealNodeForm
    abstractionLevel?: number
    degree?: number
    position?: NodePosition
    childGraphId?: GraphId
    sourceGraphId?: GraphId
    sourceNodeId?: NodeId
    noteLink?: string
}): NodeData {
    const role = overrides.role ?? 'knowledge'

    if (role === 'knowledge') {
        const kind = overrides.kind ?? 'real'
        return {
            role: 'knowledge',
            id: overrides.id,
            graphId: overrides.graphId,
            kind,
            label: overrides.label ?? overrides.id,
            summary: overrides.summary,
            degree: overrides.degree ?? 0,
            position: overrides.position,
            childGraphId: overrides.childGraphId,
            noteLink: overrides.noteLink,
        }
    }

    return {
        role: 'reference',
        id: overrides.id,
        graphId: overrides.graphId,
        referenceKind: overrides.referenceKind!,
        label: overrides.label ?? overrides.id,
        degree: overrides.degree ?? 0,
        position: overrides.position,
        sourceGraphId: overrides.sourceGraphId!,
        sourceNodeId: overrides.sourceNodeId!,
    }
}

/** 构造一条边；label 缺省为空字符串。 */
export function createEdge(overrides: {
    id: EdgeId
    graphId: GraphId
    source: NodeId
    target: NodeId
    kind: EdgeKind
    direction: EdgeDirection
    label?: string
}): EdgeData {
    return {
        id: overrides.id,
        graphId: overrides.graphId,
        source: overrides.source,
        target: overrides.target,
        kind: overrides.kind,
        direction: overrides.direction,
        label: overrides.label ?? '',
    }
}

// ═══════════ 图组装 ═══════════

/**
 * 组装一张通过 schema 校验的图：按边统计节点度数、补齐时间戳与认知状态。
 */
export function assembleGraph(params: {
    id: GraphId
    kind?: GraphKind
    title?: string
    nodes: NodeData[]
    edges: EdgeData[]
    parentGraphId?: GraphId
    ownerNodeId?: NodeId
}): GraphData {
    const degreeMap = new Map<NodeId, number>()
    for (const node of params.nodes) degreeMap.set(node.id, 0)
    for (const edge of params.edges) {
        degreeMap.set(edge.source, (degreeMap.get(edge.source) ?? 0) + 1)
        degreeMap.set(edge.target, (degreeMap.get(edge.target) ?? 0) + 1)
    }

    const now = new Date().toISOString()
    const graph: GraphData = {
        id: params.id,
        kind: params.kind ?? 'root',
        title: params.title ?? params.id,
        nodes: params.nodes.map((node) => ({
            ...node,
            degree: degreeMap.get(node.id) ?? 0,
        })),
        edges: params.edges,
        parentGraphId: params.parentGraphId,
        ownerNodeId: params.ownerNodeId,
        cognitiveState: { foldedDependencies: [] },
        createdAt: now,
        updatedAt: now,
    }

    validateOrThrow(graph)
    return graph
}

// ═══════════ 金牌/银牌测试图对 ═══════════

/**
 * 创建银牌测试图及其子图，持久化子图。
 *
 * @remarks
 * 1. 银牌图挂在金图树内（parentGraphId 指向金图），使银图内 reference 节点指向的
 *    金图与之同树：森林级不变量"引用不得跨树"要求引用闭合在同一棵树内。
 * 2. 子图经 commitGraphs 持久化，银牌图由调用方自行持久化。
 * 3. 银图内 sv-node-4（reference，communication）指向金牌图节点 node-g1；
 *    节点覆盖 real / abstract / reference，边为 directed。
 *
 * @param graphId - 银牌图 ID，缺省为 "graph-silver"
 * @returns 银牌测试图（未持久化，持久化由调用方负责）
 */
export async function createSilverTestGraph(graphId?: GraphId): Promise<GraphData> {
    const gId = graphId ?? ('graph-silver' as GraphId)

    // — 银牌父图 —
    const nodes: NodeData[] = [
        createNode({
            id: 'sv-node-1' as NodeId,
            graphId: gId,
            label: '跳转目标',
            position: { x: 50, y: 200 },
        }),
        createNode({
            id: 'sv-node-2' as NodeId,
            graphId: gId,
            label: '银牌节点B',
            position: { x: 350, y: 200 },
        }),
        createNode({
            id: 'sv-node-3' as NodeId,
            graphId: gId,
            label: '抽象节点',
            childGraphId: 'sub-silver' as GraphId,
            position: { x: 650, y: 200 },
        }),
        createNode({
            id: 'sv-node-4' as NodeId,
            graphId: gId,
            role: 'reference',
            referenceKind: 'communication',
            label: '回金牌',
            sourceGraphId: 'graph-golden' as GraphId,
            sourceNodeId: 'node-g1' as NodeId,
            position: { x: 50, y: 500 },
        }),
        createNode({
            id: 'sv-node-5' as NodeId,
            graphId: gId,
            label: '银牌节点E',
            position: { x: 350, y: 500 },
        }),
    ]
    const edges: EdgeData[] = [
        createEdge({
            id: 'edge-sv12' as EdgeId,
            graphId: gId,
            source: 'sv-node-1' as NodeId,
            target: 'sv-node-2' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
        createEdge({
            id: 'edge-sv23' as EdgeId,
            graphId: gId,
            source: 'sv-node-2' as NodeId,
            target: 'sv-node-3' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
        createEdge({
            id: 'edge-sv45' as EdgeId,
            graphId: gId,
            source: 'sv-node-4' as NodeId,
            target: 'sv-node-5' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
    ]
    const parentGraph = assembleGraph({
        id: gId,
        kind: 'subgraph',
        title: '银牌测试图',
        parentGraphId: 'graph-golden' as GraphId,
        nodes,
        edges,
    })

    // — 银牌子图 —
    const subNodes: NodeData[] = [
        createNode({
            id: 'sv-sub-1' as NodeId,
            graphId: 'sub-silver' as GraphId,
            label: '银牌子节点A',
            position: { x: 200, y: 200 },
        }),
        createNode({
            id: 'sv-sub-2' as NodeId,
            graphId: 'sub-silver' as GraphId,
            label: '银牌子节点B',
            position: { x: 500, y: 200 },
        }),
    ]
    const subEdges: EdgeData[] = [
        createEdge({
            id: 'edge-ss12' as EdgeId,
            graphId: 'sub-silver' as GraphId,
            source: 'sv-sub-1' as NodeId,
            target: 'sv-sub-2' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
    ]
    const subGraph = assembleGraph({
        id: 'sub-silver' as GraphId,
        kind: 'subgraph',
        title: '银牌子图',
        parentGraphId: gId,
        ownerNodeId: 'sv-node-3' as NodeId,
        nodes: subNodes,
        edges: subEdges,
    })
    await commitGraphs({ upserts: [subGraph], deletes: [] })

    return parentGraph
}

/**
 * 创建金牌测试图及其子图；副作用：持久化子图，并确保持久化银牌测试图。
 *
 * @remarks
 * 1. 调用前金牌子图和银牌图可能不存在，本函数内部确保它们被创建并持久化。
 * 2. 先检查银牌测试图是否已持久化，不存在则调用 createSilverTestGraph
 *    创建并持久化（含银牌子图）。
 * 3. 然后创建金牌子图并持久化。
 * 4. 金牌根图覆盖 real / abstract / virtual / reference（communication）节点
 *    和 directed / undirected 边。
 *
 * @param graphId - 金牌图 ID，缺省为 "graph-golden"
 * @returns 金牌父图 GraphData（未持久化），调用方只需持久化父图并 loadGraphToView
 */
export async function createGoldenTestGraphV2(graphId?: GraphId): Promise<GraphData> {
    const gId = graphId ?? ('graph-golden' as GraphId)

    // 确保银牌测试图已存在（金牌引用节点指向它）
    if (!(await loadGraph('graph-silver' as GraphId)).ok) {
        const silverGraph = await createSilverTestGraph()
        await commitGraphs({ upserts: [silverGraph], deletes: [] })
    }

    // — 金牌父图 —
    const nodes: NodeData[] = [
        createNode({
            id: 'node-g1' as NodeId,
            graphId: gId,
            label: '知识节点A',
            position: { x: 50, y: 200 },
        }),
        createNode({
            id: 'node-g2' as NodeId,
            graphId: gId,
            label: '知识节点B',
            position: { x: 350, y: 200 },
        }),
        createNode({
            id: 'node-g3' as NodeId,
            graphId: gId,
            label: '抽象节点',
            childGraphId: 'sub-golden' as GraphId,
            position: { x: 650, y: 200 },
        }),
        createNode({
            id: 'node-g4' as NodeId,
            graphId: gId,
            kind: 'virtual',
            label: '虚节点',
            position: { x: 950, y: 200 },
        }),
        createNode({
            id: 'node-g5' as NodeId,
            graphId: gId,
            role: 'reference',
            referenceKind: 'communication',
            label: '跳转银牌',
            sourceGraphId: 'graph-silver' as GraphId,
            sourceNodeId: 'sv-node-1' as NodeId,
            position: { x: 50, y: 500 },
        }),
        createNode({
            id: 'node-g6' as NodeId,
            graphId: gId,
            label: '知识节点C',
            position: { x: 350, y: 500 },
        }),
    ]
    const edges: EdgeData[] = [
        createEdge({
            id: 'edge-g12' as EdgeId,
            graphId: gId,
            source: 'node-g1' as NodeId,
            target: 'node-g2' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
        createEdge({
            id: 'edge-g23' as EdgeId,
            graphId: gId,
            source: 'node-g2' as NodeId,
            target: 'node-g3' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
        createEdge({
            id: 'edge-g46' as EdgeId,
            graphId: gId,
            source: 'node-g4' as NodeId,
            target: 'node-g6' as NodeId,
            kind: 'virtual',
            direction: 'undirected',
        }),
        createEdge({
            id: 'edge-g51' as EdgeId,
            graphId: gId,
            source: 'node-g5' as NodeId,
            target: 'node-g1' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
    ]
    const parentGraph = assembleGraph({
        id: gId,
        title: '金牌测试图',
        nodes,
        edges,
    })

    // — 金牌子图 —
    const subNodes: NodeData[] = [
        createNode({
            id: 'sub-g1' as NodeId,
            graphId: 'sub-golden' as GraphId,
            label: '子图节点A',
            position: { x: 200, y: 200 },
        }),
        createNode({
            id: 'sub-g2' as NodeId,
            graphId: 'sub-golden' as GraphId,
            label: '子图节点B',
            position: { x: 500, y: 200 },
        }),
    ]
    const subEdges: EdgeData[] = [
        createEdge({
            id: 'edge-sg12' as EdgeId,
            graphId: 'sub-golden' as GraphId,
            source: 'sub-g1' as NodeId,
            target: 'sub-g2' as NodeId,
            kind: 'real',
            direction: 'directed',
        }),
    ]
    const subGraph = assembleGraph({
        id: 'sub-golden' as GraphId,
        kind: 'subgraph',
        title: '金牌子图',
        parentGraphId: gId,
        ownerNodeId: 'node-g3' as NodeId,
        nodes: subNodes,
        edges: subEdges,
    })
    await commitGraphs({ upserts: [subGraph], deletes: [] })

    return parentGraph
}

// 内部自检：生成的图未通过 schema 校验即抛错，带全部 issue 明细
function validateOrThrow(graph: GraphData): void {
    const result = validateGraph(graph)
    if (!result.valid) {
        const details = result.issues
            .map((i) => `  [${i.severity}] ${i.code}: ${i.message} (target: ${i.targetType} ${i.targetId ?? ''})`)
            .join('\n')
        throw new Error(`test_case_factory: 生成的 GraphData 未通过 schema 校验。\n${details}`)
    }
}
