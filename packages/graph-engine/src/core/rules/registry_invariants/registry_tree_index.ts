/**
 * 注册表树结构的一次性预计算：每个图沿 `parentGraphId` 上行回溯的结局。
 *
 * @remarks
 * 森林级要「根归属」（源图与目标图的根是否相同），树级结构要「可解析性 + 成因」，两者同源于
 * 同一份 `parentGraphId` 上行回溯，故合并为一次预计算（`buildRegistryTreeIndex`）。由
 * `registry_validator.ts` 的 `validateRegistry` 在跑规则前调用一次，规则只读索引、不再各自回溯。
 *
 * 三种结局：`resolved`（回溯终止于 `parentGraphId === undefined` 的根）/ `cycle`（回溯再次进入
 * 本次路径上已访问的图）/ `missing-graph-in-chain`（回溯到链上某级图的数据不在注册表 —— 该图只是
 * 链上某一环的父图，对更下游的图而言它是祖先，故按「链」而非「父图」命名）。
 */

import type { GraphId, GraphRegistry } from '../../../types/graph_data'

/** 图沿 `parentGraphId` 上行回溯的结局。 */
export type GraphRootResolution =
    | { kind: 'resolved'; rootId: GraphId }
    | { kind: 'cycle' }
    | { kind: 'missing-graph-in-chain'; missingGraphId: GraphId }

/** 图 → 根解析结局的索引，由 `buildRegistryTreeIndex` 对注册表全量构建。 */
export type RegistryTreeIndex = Map<GraphId, GraphRootResolution>

/**
 * 对注册表全量构建「图 → 根解析结局」索引。
 *
 * @remarks
 * 路径压缩回溯（`onPath` 终止，等价 Tarjan 着色），总 O(N)：
 * - `onPath` 记录本次回溯已走过的图，成环时据此终止；
 * - 命中已算出的结局或本次路径时，把整条 `path` 写回同一结局（路径压缩）——每个图至多进入
 *   一次 `path`，故不随链深退化。
 *
 * 每个图数据结构上至多一个父图 → 结构是函数式森林、无菱形，不存在「同一图两种结局」的冲突。
 *
 * @param registry - 待建索引的注册表（不修改）
 * @returns 注册表内每个图的根解析结局
 */
export function buildRegistryTreeIndex(registry: GraphRegistry): RegistryTreeIndex {
    const resolution: RegistryTreeIndex = new Map()

    for (const startGraphId of registry.keys()) {
        if (resolution.has(startGraphId)) continue

        const path: GraphId[] = []
        const onPath = new Set<GraphId>()
        let currentId = startGraphId
        let outcome: GraphRootResolution

        while (true) {
            const known = resolution.get(currentId)
            if (known !== undefined) {
                outcome = known
                break
            }

            if (onPath.has(currentId)) {
                outcome = { kind: 'cycle' }
                break
            }

            const graph = registry.get(currentId)
            if (!graph) {
                // 链上该级图的数据不在注册表：不作为 path 成员（它没有结局可写回）
                outcome = { kind: 'missing-graph-in-chain', missingGraphId: currentId }
                break
            }

            // 登记当前图（成环入口已在上一轮迭代登记，此处不重复）。位置被两侧夹住、缺一不可：
            // - 必须在 `onPath.has` 判定**之后**：若提到循环开头，刚登记的 currentId 会被自己判成环；
            // - 必须在 `resolved` 判定**之前**：否则「自身即根」的图不落索引项（森林级会整片漏判）。
            onPath.add(currentId)
            path.push(currentId)

            if (graph.parentGraphId === undefined) {
                outcome = { kind: 'resolved', rootId: currentId }
                break
            }

            currentId = graph.parentGraphId
        }

        for (const pathGraphId of path) {
            resolution.set(pathGraphId, outcome)
        }
    }

    return resolution
}

/**
 * 取图的根解析结局。
 *
 * @remarks
 * 索引对注册表内每个图都有一条记录。传入不在注册表的图 id（如引用的目标图）时，它同样无法
 * 解析到根，故回退为 `missing-graph-in-chain`——调用方据 `kind` 判定「解析不出」，恒不等于
 * `resolved`；对非成员 id 而言该表述字面为真（它的数据确实不在注册表）。
 *
 * @param treeIndex - `buildRegistryTreeIndex` 的产物
 * @param graphId - 待查询的图 id
 * @returns 该图的根解析结局
 */
export function resolutionOf(treeIndex: RegistryTreeIndex, graphId: GraphId): GraphRootResolution {
    return treeIndex.get(graphId) ?? { kind: 'missing-graph-in-chain', missingGraphId: graphId }
}
