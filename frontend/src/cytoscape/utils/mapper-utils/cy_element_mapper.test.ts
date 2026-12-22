/**
 * cy_element_mapper 的单元测试。
 *
 * @remarks
 * 覆盖：节点 position 必须拷贝值而非传引用（Cytoscape 会按引用存储并在
 * cy.json 更新时原地写回，防止 move 预览污染 GraphData）、无 position 节点映射为
 * undefined、折叠过滤后目标节点不进入渲染结果、节点 / 边公式标签映射与普通文本标签保持不变。
 */

import { createEdge, createNode } from '@/dev/test_case_factory'
import { mapGraphDataToCyElements } from './cy_element_mapper'

import type { EdgeData, EdgeId, GraphData, GraphId, NodeId } from '@my-project/graph-engine'

const GRAPH_ID = 'graph-root-1' as GraphId

function buildGraph(nodes: ReturnType<typeof createNode>[], edges: EdgeData[] = []): GraphData {
    return {
        id: GRAPH_ID,
        kind: 'root',
        title: 'mapper test',
        nodes,
        edges,
        cognitiveState: { foldedDependencies: [] },
    }
}

describe('mapGraphDataToCyElements', () => {
    test('节点 position 是拷贝而非引用——修改渲染结果不污染源图', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
            position: { x: 100, y: 200 },
        })
        const graph = buildGraph([node])

        const elements = mapGraphDataToCyElements(graph)
        const cyNode = elements.nodes[0]!

        // Cytoscape 构造 Element 时按引用存 position，cy.json 更新会原地写回该对象。
        // mapper 若直接传 node.position（graphView 场景下是 Vue reactive Proxy），
        // 预览 sync 就会把预览位置写穿回 graphStore.graphView。此处验证隔离。
        cyNode.position!.x = 999
        cyNode.position!.y = 888

        expect(node.position).toEqual({ x: 100, y: 200 })
        expect(graph.nodes[0]!.position).toEqual({ x: 100, y: 200 })
    })

    test('position 值正确透传', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
            position: { x: 350, y: -120 },
        })

        const elements = mapGraphDataToCyElements(buildGraph([node]))

        expect(elements.nodes[0]!.position).toEqual({ x: 350, y: -120 })
    })

    test('节点无 position 时映射为 undefined', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
        })

        const elements = mapGraphDataToCyElements(buildGraph([node]))

        expect(elements.nodes[0]!.position).toBeUndefined()
    })

    test('折叠隐藏的节点不进入渲染结果', () => {
        const parent = createNode({
            id: 'node-parent' as NodeId,
            graphId: GRAPH_ID,
            position: { x: 0, y: 0 },
        })
        const child = createNode({
            id: 'node-child' as NodeId,
            graphId: GRAPH_ID,
            position: { x: 10, y: 10 },
            childGraphId: 'graph-sub-1' as GraphId,
        })
        const graph = buildGraph([parent, child])
        graph.cognitiveState = {
            foldedDependencies: [
                {
                    targetNodeId: 'node-parent' as NodeId,
                    foldedNodeIds: ['node-child' as NodeId],
                },
            ],
        }

        const elements = mapGraphDataToCyElements(graph)

        expect(elements.nodes.map((n) => n.data.id)).not.toContain('node-child')
        expect(elements.nodes.map((n) => n.data.id)).toContain('node-parent')
    })
})

describe('公式标签映射', () => {
    test('普通标签保持原 label，labelHtml 为空串', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
            label: '普通标签',
        })

        const elements = mapGraphDataToCyElements(buildGraph([node]))
        const data = elements.nodes[0]!.data

        expect(data.label).toBe('普通标签')
        expect(data.labelHtml).toBe('')
    })

    test('节点公式标签清空原生 label 并写入渲染 HTML', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
            label: '质能方程 $E=mc^2$',
        })

        const elements = mapGraphDataToCyElements(buildGraph([node]))
        const data = elements.nodes[0]!.data

        expect(data.label).toBe('')
        expect(data.labelHtml).toContain('质能方程 ')
        expect(data.labelHtml).toContain('class="katex"')
    })

    test('混排文本与公式：纯文本段保留在同一份 HTML 中', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
            label: '前 $a+b$ 后',
        })

        const elements = mapGraphDataToCyElements(buildGraph([node]))
        const data = elements.nodes[0]!.data

        expect(data.label).toBe('')
        expect(data.labelHtml).toContain('前 ')
        expect(data.labelHtml).toContain('class="katex"')
        expect(data.labelHtml).toContain(' 后')
    })

    test('边公式标签清空原生 label 并写入渲染 HTML', () => {
        const source = createNode({ id: 'node-a' as NodeId, graphId: GRAPH_ID })
        const target = createNode({ id: 'node-b' as NodeId, graphId: GRAPH_ID })
        const edge = createEdge({
            id: 'edge-ab' as EdgeId,
            graphId: GRAPH_ID,
            source: source.id,
            target: target.id,
            kind: 'real',
            direction: 'directed',
            label: '关系 $\\alpha$',
        })

        const elements = mapGraphDataToCyElements(buildGraph([source, target], [edge]))
        const data = elements.edges[0]!.data

        expect(data.label).toBe('')
        expect(data.labelHtml).toContain('关系 ')
        expect(data.labelHtml).toContain('class="katex"')
    })

    test('边 label 为 undefined 时不报错、labelHtml 为空串', () => {
        const source = createNode({ id: 'node-a' as NodeId, graphId: GRAPH_ID })
        const target = createNode({ id: 'node-b' as NodeId, graphId: GRAPH_ID })
        const edge: EdgeData = {
            ...createEdge({
                id: 'edge-ab' as EdgeId,
                graphId: GRAPH_ID,
                source: source.id,
                target: target.id,
                kind: 'real',
                direction: 'directed',
            }),
            label: undefined,
        }

        const elements = mapGraphDataToCyElements(buildGraph([source, target], [edge]))
        const data = elements.edges[0]!.data

        expect(data.label).toBeUndefined()
        expect(data.labelHtml).toBe('')
    })

    test('纯文本中的 \\$ 还原为字面量 $，不生成公式标签', () => {
        const node = createNode({
            id: 'node-a' as NodeId,
            graphId: GRAPH_ID,
            label: '价格 \\$5',
        })

        const elements = mapGraphDataToCyElements(buildGraph([node]))
        const data = elements.nodes[0]!.data

        expect(data.label).toBe('价格 $5')
        expect(data.labelHtml).toBe('')
    })

    test('未闭合或不合法的 $ 按普通文本处理，不误判为公式', () => {
        const unclosed = createNode({
            id: 'node-unclosed' as NodeId,
            graphId: GRAPH_ID,
            label: '未闭合 $E=mc^2',
        })
        const currency = createNode({
            id: 'node-currency' as NodeId,
            graphId: GRAPH_ID,
            label: '价格 $5 元',
        })

        const elements = mapGraphDataToCyElements(buildGraph([unclosed, currency]))

        for (const node of elements.nodes) {
            expect(node.data.label).not.toBe('')
            expect(node.data.labelHtml).toBe('')
        }
        expect(elements.nodes[0]!.data.label).toBe('未闭合 $E=mc^2')
        expect(elements.nodes[1]!.data.label).toBe('价格 $5 元')
    })
})
