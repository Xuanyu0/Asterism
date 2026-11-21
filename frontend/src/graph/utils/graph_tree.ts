/**
 * 图谱树成员收集的工具（{@link collectDescendantIds}）。
 */

import type { GraphId } from '@my-project/graph-engine'

/**
 * 从 rootId 起做 BFS，收集自身与全部后代的图 id。
 *
 * @remarks
 * 入参只需 id 与可选 parentGraphId，内存注册表、已加载图列表等皆可。
 * visited 集合防御异常数据成环（正常数据单亲不成环，防御性保留，如自身为父的坏数据）。
 *
 * @param rootId - 起始图 id
 * @param graphs - 参与遍历的图序列（只需 id 与 parentGraphId）
 * @returns BFS 层序图 id（根图在首）；rootId 不在 graphs 中时仅含自身
 */
export function collectDescendantIds(
    rootId: GraphId,
    graphs: Iterable<{ id: GraphId; parentGraphId?: GraphId }>,
): GraphId[] {
    // 阶段一：建 parentGraphId → 子图 id 索引；无父图的根图不入表
    const childrenByParent = new Map<GraphId, GraphId[]>()

    for (const graph of graphs) {
        const parentId = graph.parentGraphId
        if (!parentId) continue

        const siblings = childrenByParent.get(parentId)
        if (siblings) siblings.push(graph.id)
        else childrenByParent.set(parentId, [graph.id])
    }

    // 阶段二：从 rootId 起 BFS，层序收集自身与全部后代
    const ids: GraphId[] = []
    const visited = new Set<GraphId>()
    const queue: GraphId[] = [rootId]
    let head = 0

    while (head < queue.length) {
        const graphId = queue[head++]
        if (graphId === undefined || visited.has(graphId)) continue
        visited.add(graphId)
        ids.push(graphId)
        queue.push(...(childrenByParent.get(graphId) ?? []))
    }

    return ids
}
