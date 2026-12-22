/**
 * 将 GraphData 映射为 Cytoscape 渲染元素。
 *
 * @remarks
 * 纯编排：折叠过滤后，映射节点 / 边的标签（公式标签渲染为 labelHtml，原生 label 置空）、
 * 视觉尺寸参数与 CSS class。
 */

import type { EdgeData, EdgeId, GraphData, NodeData, NodeId, NodePosition } from '@my-project/graph-engine'

import { renderLabel, parseLabel } from '@my-project/label-renderer'

import { getNodeClasses, getEdgeClasses } from './class_mapper'
import {
    computeNodeDiameter,
    computeFontSize,
    computeEdgeWidth,
    buildNodeMassLookup,
    calcEdgeDistance,
} from './visual_mapper'
import { extractFoldFilter } from './fold_filter'

interface CyNodeElement {
    group: 'nodes'
    data: {
        id: NodeId
        label: string
        labelHtml: string
        nodeDiameter: number
        fontSize: number
    }
    position?: NodePosition
    classes?: string[]
}

interface CyEdgeElement {
    group: 'edges'
    data: {
        id: EdgeId
        source: NodeId
        target: NodeId
        label?: string
        labelHtml: string
        edgeWidth: number
    }
    classes?: string[]
}

/**
 * Cytoscape 渲染元素集合。
 */
export interface CyElements {
    nodes: CyNodeElement[]
    edges: CyEdgeElement[]
}

/** `mapGraphDataToCyElements` 的调用选项。 */
export interface MapGraphDataOptions {
    /** 是否渲染公式标签；仅尺寸计算时传 false，跳过 KaTeX 渲染。 */
    renderLabels?: boolean
}

/**
 * 将 GraphData 映射为 Cytoscape elements，被折叠隐藏的节点及其相关边不进入结果。
 */
export function mapGraphDataToCyElements(graph: GraphData, options: MapGraphDataOptions = {}): CyElements {
    const { foldedNodeIds, foldedParentIds } = extractFoldFilter(graph)
    const nodeMassLookup = buildNodeMassLookup(graph.nodes)
    const renderLabels = options.renderLabels ?? true

    return {
        nodes: graph.nodes
            .filter((node) => !foldedNodeIds.has(node.id))
            .map((node) => mapNodeToCyElement(node, foldedParentIds, renderLabels)),

        edges: graph.edges
            .filter((edge) => !foldedNodeIds.has(edge.source) && !foldedNodeIds.has(edge.target))
            .map((edge) => mapEdgeToCyElement(edge, nodeMassLookup, renderLabels)),
    }
}

function mapNodeToCyElement(node: NodeData, foldedParentIds: Set<NodeId>, renderLabels: boolean): CyNodeElement {
    return {
        group: 'nodes',
        data: {
            id: node.id,
            ...mapLabelFields(node.label, renderLabels),
            nodeDiameter: computeNodeDiameter(node.degree),
            fontSize: computeFontSize(node.degree),
        },
        // 拷贝 position 的值而非传引用：Cytoscape 构造元素时按引用存下 position 对象
        // （element.mjs 的 _private.position），之后 cy.json 更新会经 ele.position() 原地写回该对象。
        // 传入的若是 GraphData 的 position（graphView 场景下是 Vue reactive Proxy），
        // 预览 sync 就会把预览位置写穿回 graphStore.graphView。渲染层必须持有自己的副本，
        // GraphData 是唯一事实源。
        position: node.position ? { x: node.position.x, y: node.position.y } : undefined,
        classes: getNodeClasses(node, foldedParentIds),
    }
}

function mapEdgeToCyElement(
    edge: EdgeData,
    nodeLookup: Map<NodeId, { mass: number; position?: NodePosition }>,
    renderLabels: boolean,
): CyEdgeElement {
    const src = nodeLookup.get(edge.source)
    const tgt = nodeLookup.get(edge.target)
    const dist = calcEdgeDistance(src, tgt)

    return {
        group: 'edges',
        data: {
            id: edge.id,
            source: edge.source,
            target: edge.target,
            ...mapEdgeLabelFields(edge.label, renderLabels),
            edgeWidth: computeEdgeWidth(src?.mass ?? 1, tgt?.mass ?? 1, dist),
        },
        classes: getEdgeClasses(edge),
    }
}

function mapEdgeLabelFields(label: string | undefined, renderLabels: boolean): { label?: string; labelHtml: string } {
    if (label === undefined) {
        return { label: undefined, labelHtml: '' }
    }
    return mapLabelFields(label, renderLabels)
}

function mapLabelFields(label: string, renderLabels: boolean): { label: string; labelHtml: string } {
    if (!renderLabels) {
        return { label, labelHtml: '' }
    }
    if (!label.includes('$') && !label.includes('\\')) {
        return { label, labelHtml: '' }
    }

    const cached = labelRenderCache.get(label)
    if (cached) return cached

    const rendered = renderLabel(label)
    const result = rendered.hasFormula
        ? { label: '', labelHtml: rendered.html }
        : { label: plainTextOf(label), labelHtml: '' }
    rememberLabelRender(label, result)
    return result
}

function plainTextOf(label: string): string {
    let text = ''
    for (const segment of parseLabel(label)) {
        if (segment.kind === 'text') text += segment.text
    }
    return text
}

function rememberLabelRender(label: string, result: LabelRenderResult): void {
    if (labelRenderCache.size >= LABEL_RENDER_CACHE_LIMIT) {
        const oldest = labelRenderCache.keys().next().value
        if (oldest !== undefined) labelRenderCache.delete(oldest)
    }
    labelRenderCache.set(label, result)
}

interface LabelRenderResult {
    label: string
    labelHtml: string
}

const LABEL_RENDER_CACHE_LIMIT = 256
const labelRenderCache = new Map<string, LabelRenderResult>()
