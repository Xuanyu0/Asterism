/**
 * apply_batches.test.ts
 *
 * 测试 applyBatches 多图批处理（批次判别联合分派：inGraph 委托 applyBatch + graphLevel 路由兑现 + 路由逆元构造）。
 */

import { applyBatches } from '../../src/core/apply_batches'
import { deconstruct } from '../../src/compose/cognitive/deconstruct'
import type { GraphData, GraphId, GraphRegistry, NodeId } from '../../src/types/graph_data'
import type { OperationBatch } from '../../src/types/compose_types'
import type { AtomicGraphOperation, AtomicOperationInGraph } from '../../src/types/atomic_operations'
import { createNode, createEdge, assembleGraph, createDeconstructInputGraph } from '../test_case_factory'

const G = 'parent' as GraphId
const CHILD = 'child' as GraphId
const TEST_NOW = '2026-01-01T00:00:00.000Z'

function makeParentGraph(): GraphData {
    return assembleGraph({
        id: G,
        nodes: [createNode({ id: 'n0' as NodeId, graphId: G }), createNode({ id: 'n1' as NodeId, graphId: G })],
        edges: [],
    })
}

function makeEmptyChildGraph(): GraphData {
    return assembleGraph({
        id: CHILD,
        kind: 'subgraph',
        nodes: [],
        edges: [],
    })
}

function makeRegistry(...graphs: GraphData[]): GraphRegistry {
    return new Map(graphs.map((g) => [g.id, g]))
}

function addNodeOp(id: string, graphId: GraphId): AtomicOperationInGraph {
    return {
        type: 'add_node',
        node: createNode({ id: id as NodeId, graphId }),
    }
}

// ═══════════ 批次判别分派：inGraph 委托 applyBatch ═══════════

describe('applyBatches 图内批（inGraph 委托）', () => {
    test('图内批委托 applyBatch 执行', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [addNodeOp('n2', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        const newParent = result.registry.get(G)!
        expect(newParent.nodes).toHaveLength(3)
        expect(newParent).not.toBe(parent) // 变化图是新引用
    })

    test('图内批操作不存在的图：校验失败整批丢弃（显式错误）', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry() // 空注册表，无任何图

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent, // parent 不在注册表
                    operations: [addNodeOp('n2', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 原样返回，不隐式创建
        expect(result.validation.issues[0]?.code).toBe('BATCH_GRAPH_NOT_FOUND')
    })

    test('inGraph 批混入图级操作：批级契约校验失败整批丢弃', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    // 混入 add_graph（图级操作）——类型层面 as 断言绕过，运行时须捕获
                    operations: [
                        addNodeOp('n2', G),
                        {
                            type: 'add_graph',
                            graph: child,
                        } as unknown as AtomicOperationInGraph,
                    ],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 原样返回
        expect(result.validation.issues[0]?.code).toBe('BATCH_KIND_MISMATCH')
    })

    test('图内逆元经 createReversalInGraph 构造', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [addNodeOp('n2', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        const reversal = result.reversalBatches.flatMap((r) => r.operations)
        expect(reversal).toEqual([{ type: 'delete_node', nodeId: 'n2' }])
    })

    test('batch.graph 为旧对象时，inGraph 批基于注册表最新图执行并保留最新内容', () => {
        const staleParent = makeParentGraph() // 旧对象：title 'parent'，仅 n0 / n1
        const latestParent = assembleGraph({
            id: G,
            title: '最新标题',
            nodes: [
                createNode({ id: 'n0' as NodeId, graphId: G }),
                createNode({ id: 'n1' as NodeId, graphId: G }),
                createNode({ id: 'n-latest' as NodeId, graphId: G }),
            ],
            edges: [],
        })
        const registry = makeRegistry(latestParent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: staleParent,
                    operations: [addNodeOp('n2', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        const updated = result.registry.get(G)!
        expect(updated.title).toBe('最新标题')
        expect(updated.nodes).toHaveLength(4)
        expect(updated.nodes.map((node) => node.id)).toContain('n-latest')
        expect(updated.nodes.map((node) => node.id)).toContain('n2')
    })

    test('同一图跨批修改，后续基于前一批结果', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [addNodeOp('n2', G)],
                },
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [addNodeOp('n3', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.get(G)!.nodes).toHaveLength(4)
    })
})

// ═══════════ 批次判别分派：graphLevel 路由兑现 ═══════════

describe('applyBatches 图级批（graphLevel 路由兑现）', () => {
    test('路由函数：add_graph 空图 + 批内图内操作填充', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)
        const emptyChild = makeEmptyChildGraph()

        const batches: OperationBatch[] = [
            // add_graph 批在子图填充批之前
            {
                kind: 'graphLevel',
                operations: [{ type: 'add_graph', graph: emptyChild }],
            },
            {
                kind: 'inGraph',
                graph: emptyChild,
                operations: [addNodeOp('c0', CHILD), addNodeOp('c1', CHILD)],
            },
        ]

        const result = applyBatches(registry, batches, { executedAt: TEST_NOW })

        expect(result.validation.valid).toBe(true)
        const child = result.registry.get(CHILD)!
        expect(child.nodes).toHaveLength(2) // 后续图内批覆盖 add_graph 注册的空图（顺序由操作构造方保证）
        // 逆元序列含 add_graph 的逆元 delete_graph（携带空图骨架）
        const reversal = result.reversalBatches.flatMap((r) => r.operations)
        expect(reversal).toContainEqual({
            type: 'delete_graph',
            graph: emptyChild,
        })
    })

    test('路由函数：add_graph 用操作自带图注册（未被批内构造）', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)
        const child = assembleGraph({
            id: CHILD,
            kind: 'subgraph',
            parentGraphId: G,
            nodes: [],
            edges: [],
        })

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'add_graph', graph: child }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.get(CHILD)).toBe(child) // 直接用操作自带图引用
    })

    test('路由函数：delete_graph 注销', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent, child)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'delete_graph', graph: child }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.has(CHILD)).toBe(false)
        // 逆元序列含 delete_graph 的逆元 add_graph（携带被删空图骨架）
        const reversal = result.reversalBatches.flatMap((r) => r.operations)
        expect(reversal).toContainEqual({ type: 'add_graph', graph: child })
    })

    test('delete_graph 非空目标图：图级校验失败整批丢弃', () => {
        const parent = makeParentGraph() // parent 有节点（非空）
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'delete_graph', graph: parent }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 原样返回，注册表不变
        expect(result.registry.has(G)).toBe(true)
    })

    test('graphLevel 批混入图内操作：批级契约校验失败整批丢弃', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    // 混入 add_node（图内操作）——类型层面 as 断言绕过，运行时须捕获
                    operations: [
                        { type: 'add_graph', graph: child },
                        addNodeOp('n2', G) as unknown as AtomicGraphOperation,
                    ],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 原样返回
        expect(result.validation.issues[0]?.code).toBe('BATCH_KIND_MISMATCH')
    })
})

// ═══════════ 路由逆元构造函数：add ↔ delete 互逆 ═══════════

describe('applyBatches 图级逆元（路由逆元构造函数）', () => {
    test('add_graph 逆元 = delete_graph', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)
        const child = makeEmptyChildGraph()

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'add_graph', graph: child }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        const reversal = result.reversalBatches.flatMap((r) => r.operations)
        expect(reversal).toEqual([{ type: 'delete_graph', graph: child }])
    })

    test('delete_graph 逆元 = add_graph（携带被删空图骨架）', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent, child)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'delete_graph', graph: child }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        const reversal = result.reversalBatches.flatMap((r) => r.operations)
        expect(reversal).toHaveLength(1)
        expect(reversal[0]).toMatchObject({ type: 'add_graph' })

        const addGraphOp = reversal[0] as {
            type: 'add_graph'
            graph: GraphData
        }
        expect(addGraphOp.graph.id).toBe(CHILD)
        expect(addGraphOp.graph.nodes).toEqual(child.nodes) // 携带被删空图骨架
    })
})

// ═══════════ update_graph：整图替换（路由兑现 + 逆元 + 批级契约） ═══════════

describe('applyBatches update_graph（整图替换）', () => {
    const OTHER_NOW = '2026-03-03T03:03:03.000Z'
    const REPLAY_NOW = '2026-04-04T04:04:04.000Z'

    function renamedGraph(graph: GraphData, title: string): GraphData {
        return { ...graph, title }
    }

    test('路由函数：未携带时间戳时 createdAt / updatedAt 兜底 executedAt，title 替换', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent, child)

        // 去掉时间戳：模拟正向操作构造（未携带 createdAt / updatedAt）
        const { createdAt, updatedAt, ...noStamp } = renamedGraph(parent, '新标题')
        const opGraph: GraphData = noStamp

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: opGraph }],
                },
            ],
            { executedAt: OTHER_NOW },
        )

        expect(result.validation.valid).toBe(true)
        const updated = result.registry.get(G)!
        expect(updated.title).toBe('新标题')
        expect(updated.createdAt).toBe(OTHER_NOW) // 未携带 → executedAt
        expect(updated.updatedAt).toBe(OTHER_NOW) // 未携带 → executedAt
        expect(updated).not.toBe(parent)
        // 未命中的其他图引用复用（不深拷贝）
        expect(result.registry.get(CHILD)).toBe(child)
    })

    test('路由函数：携带时间戳时 createdAt / updatedAt 保留原值', () => {
        const parent = makeParentGraph() // createdAt = updatedAt = TEST_NOW
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: renamedGraph(parent, '新标题') }],
                },
            ],
            { executedAt: OTHER_NOW },
        )

        expect(result.validation.valid).toBe(true)
        const updated = result.registry.get(G)!
        expect(updated.title).toBe('新标题')
        expect(updated.createdAt).toBe(parent.createdAt) // 携带 → 保留原值
        expect(updated.updatedAt).toBe(parent.updatedAt) // 携带 → 保留原值（不刷成 executedAt）
    })

    test('update_graph 目标图不存在：校验失败整批丢弃，注册表不变', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry() // 空注册表

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: renamedGraph(parent, '新标题') }],
                },
            ],
            { executedAt: OTHER_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 原样返回
        expect(result.validation.issues[0]?.code).toBe('UPDATE_GRAPH_NOT_FOUND')
    })

    test('逆元携带操作前旧图（旧 title + 旧 updatedAt）；回放逆元批后 title 回退且 updatedAt 恢复旧值', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: renamedGraph(parent, '新标题') }],
                },
            ],
            { executedAt: OTHER_NOW },
        )

        const reversal = result.reversalBatches.flatMap((r) => r.operations)
        expect(reversal).toHaveLength(1)
        const updateOp = reversal[0] as { type: 'update_graph'; graph: GraphData }
        expect(updateOp.type).toBe('update_graph')
        expect(updateOp.graph).toBe(parent) // 操作前旧图引用
        expect(updateOp.graph.title).toBe('parent') // 旧 title
        expect(updateOp.graph.updatedAt).toBe(parent.updatedAt) // 旧 updatedAt

        // undo 语义：回放逆元批——title 回退且 updatedAt 恢复旧值（历史时刻），而非回放时刻
        const undoResult = applyBatches(
            result.registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: updateOp.graph }],
                },
            ],
            { executedAt: REPLAY_NOW },
        )

        expect(undoResult.validation.valid).toBe(true)
        const undone = undoResult.registry.get(G)!
        expect(undone.title).toBe('parent')
        expect(undone.updatedAt).toBe(parent.updatedAt) // 恢复旧 updatedAt
        expect(undone.updatedAt).not.toBe(REPLAY_NOW) // 非回放时刻
    })

    test('update_graph 后同图图内批基于更新后状态执行（latestGraphs 同步）', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: renamedGraph(parent, '新标题') }],
                },
                {
                    kind: 'inGraph',
                    graph: parent, // 引用为操作前旧图，应被 latestGraphs 覆盖
                    operations: [addNodeOp('n2', G)],
                },
            ],
            { executedAt: OTHER_NOW },
        )

        expect(result.validation.valid).toBe(true)
        const updated = result.registry.get(G)!
        expect(updated.title).toBe('新标题') // 后续批基于更新后数据，title 未被旧引用覆盖
        expect(updated.nodes).toHaveLength(3)
    })

    test('inGraph 批混入 update_graph：批级契约校验失败整批丢弃', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [
                        addNodeOp('n2', G),
                        {
                            type: 'update_graph',
                            graph: renamedGraph(parent, '新标题'),
                        } as unknown as AtomicOperationInGraph,
                    ],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        expect(result.validation.issues[0]?.code).toBe('BATCH_KIND_MISMATCH')
    })

    test('graphLevel 批含 update_graph 混入图内操作：批级契约校验失败整批丢弃', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [
                        { type: 'update_graph', graph: renamedGraph(parent, '新标题') },
                        addNodeOp('n2', G) as unknown as AtomicGraphOperation,
                    ],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        expect(result.validation.issues[0]?.code).toBe('BATCH_KIND_MISMATCH')
    })
})

// ═══════════ update_graph 语义（title 已撤出；不变量兜底整批丢弃） ═══════════

describe('applyBatches update_graph 语义与不变量', () => {
    test('update_graph 全量替换带入重复节点 id：Phase 3 NODE_ID_DUPLICATED，整批丢弃、注册表不变', () => {
        const parent = makeParentGraph() // n0, n1
        const registry = makeRegistry(parent)
        const dupIdGraph: GraphData = {
            ...parent,
            nodes: [...parent.nodes, { ...parent.nodes[0]! }],
        }

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: dupIdGraph }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        expect(result.validation.issues.some((i) => i.code === 'NODE_ID_DUPLICATED')).toBe(true)
    })

    test('update_graph 全量替换带入重复边 id：Phase 3 EDGE_ID_DUPLICATED，整批丢弃、注册表不变', () => {
        const parent = assembleGraph({
            id: G,
            nodes: [createNode({ id: 'n0' as NodeId, graphId: G }), createNode({ id: 'n1' as NodeId, graphId: G })],
            edges: [
                createEdge({
                    id: 'e0' as NodeId,
                    graphId: G,
                    source: 'n0' as NodeId,
                    target: 'n1' as NodeId,
                    kind: 'real',
                    direction: 'directed',
                }),
            ],
        })
        const registry = makeRegistry(parent)
        const dupEdgeGraph: GraphData = {
            ...parent,
            edges: [...parent.edges, { ...parent.edges[0]! }],
        }

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: dupEdgeGraph }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        expect(result.validation.issues.some((i) => i.code === 'EDGE_ID_DUPLICATED')).toBe(true)
    })

    test('子图改为与 root 同名：不拦截（title 唯一性已撤出引擎）', () => {
        const parent = makeParentGraph() // root，title 'parent'
        const child = makeEmptyChildGraph() // 子图，title 'child'
        const registry = makeRegistry(parent, child)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: { ...child, title: 'parent' } }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.get(CHILD)!.title).toBe('parent')
    })

    test('改回自身当前 title：不拦截', () => {
        const parent = makeParentGraph() // root，title 'parent'
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'update_graph', graph: { ...parent, title: 'parent' } }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.get(G)!.title).toBe('parent')
    })
})

// ═══════════ 事务性与纯函数 ═══════════

describe('applyBatches 事务性与纯函数', () => {
    test('事务失败整批丢弃，注册表不变', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)

        // n0 已存在 → add_node 校验失败
        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [addNodeOp('n0', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 原样返回
        expect(result.registry.get(G)).toBe(parent)
    })

    test('纯函数：不修改入参注册表，复用未变化图引用', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent, child)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'inGraph',
                    graph: parent,
                    operations: [addNodeOp('n2', G)],
                },
            ],
            { executedAt: TEST_NOW },
        )

        // 入参注册表不变
        expect(registry.get(G)).toBe(parent)
        expect(registry.get(CHILD)).toBe(child)
        // 未变化图复用引用
        expect(result.registry.get(CHILD)).toBe(child)
        // 变化图是新引用
        expect(result.registry.get(G)).not.toBe(parent)
    })
})

// ═══════════ U-1：add_graph 补写图级时间戳 ═══════════

describe('U-1：add_graph 补写图级时间戳', () => {
    test('deconstruct 真实 compose → applyBatches 后，新建子图 createdAt/updatedAt = executedAt', () => {
        const parent = createDeconstructInputGraph()
        const registry = makeRegistry(parent)

        const CUSTOM_NOW = '2026-02-02T02:02:02.000Z'

        const { batches } = deconstruct({
            nodeId: 'decon-A' as NodeId,
            parentGraph: parent,
        })

        const result = applyBatches(registry, batches, {
            executedAt: CUSTOM_NOW,
        })

        expect(result.validation.valid).toBe(true)

        // 子图 id 由 deconstruct 内部生成：从 add_graph 批读取
        const graphLevelBatch = batches[0]!
        expect(graphLevelBatch.kind).toBe('graphLevel')
        const addGraphOp = graphLevelBatch.operations[0] as {
            type: 'add_graph'
            graph: GraphData
        }
        const childId = addGraphOp.graph.id

        const child = result.registry.get(childId)!
        expect(child.createdAt).toBe(CUSTOM_NOW)
        expect(child.updatedAt).toBe(CUSTOM_NOW)
    })
})

// ═══════════ G01：add_graph 同 ID 判重 ═══════════

describe('G01 add_graph 排除已存在图 ID', () => {
    test('同 ID 非空图被拒：原图保留且不生成 delete_graph 逆元', () => {
        const parent = makeParentGraph()
        const registry = makeRegistry(parent)
        const duplicateEmpty = assembleGraph({ id: G, nodes: [], edges: [] })

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'add_graph', graph: duplicateEmpty }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.validation.issues[0]?.code).toBe('ADD_GRAPH_ALREADY_EXISTS')
        expect(result.validation.issues[0]?.message).not.toContain(G)
        expect(result.registry).toBe(registry)
        expect(result.registry.get(G)).toBe(parent)
        expect(result.registry.get(G)!.nodes).toHaveLength(2)
        expect(result.reversalBatches).toHaveLength(0)
    })

    test('正常新 ID 仍成功注册并生成 delete_graph 逆元', () => {
        const parent = makeParentGraph()
        const child = makeEmptyChildGraph()
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [
                {
                    kind: 'graphLevel',
                    operations: [{ type: 'add_graph', graph: child }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.get(CHILD)).toBe(child)
        const reversal = result.reversalBatches.flatMap((item) => item.operations)
        expect(reversal).toContainEqual({ type: 'delete_graph', graph: child })
    })
})

// ═══════════ G07：同图标签双向同步与跨图边界 ═══════════

describe('G07 同图标签同步', () => {
    test('改源与改引用同步，按日志撤销逐步恢复双方旧标签', () => {
        const sourceNode = createNode({ id: 'src' as NodeId, graphId: G, label: 'a' })
        const refNode = createNode({
            id: 'r' as NodeId,
            graphId: G,
            role: 'reference',
            referenceKind: 'communication',
            sourceGraphId: G,
            sourceNodeId: 'src' as NodeId,
            label: 'a',
        })
        const graph = assembleGraph({ id: G, nodes: [sourceNode, refNode], edges: [] })
        const labelsOf = (registry: GraphRegistry): [string, string] => {
            const nodes = registry.get(G)!.nodes
            return [nodes.find((node) => node.id === 'src')!.label, nodes.find((node) => node.id === 'r')!.label]
        }

        const r1 = applyBatches(
            makeRegistry(graph),
            [
                {
                    kind: 'inGraph',
                    graph,
                    operations: [{ type: 'update_node', node: { ...sourceNode, label: 'NEW' } }],
                },
            ],
            { executedAt: TEST_NOW },
        )
        expect(r1.validation.valid).toBe(true)
        expect(labelsOf(r1.registry)).toEqual(['NEW', 'NEW'])

        const graphAfterSourceEdit = r1.registry.get(G)!
        const refAfterSourceEdit = graphAfterSourceEdit.nodes.find((node) => node.id === 'r')!
        const r2 = applyBatches(
            r1.registry,
            [
                {
                    kind: 'inGraph',
                    graph: graphAfterSourceEdit,
                    operations: [
                        {
                            type: 'update_node',
                            node: { ...refAfterSourceEdit, label: 'THIRD' },
                        },
                    ],
                },
            ],
            { executedAt: TEST_NOW },
        )
        expect(r2.validation.valid).toBe(true)
        expect(labelsOf(r2.registry)).toEqual(['THIRD', 'THIRD'])

        const undoRefBatches: OperationBatch[] = r2.reversalBatches.map((item) => ({
            kind: 'inGraph',
            graph: r2.registry.get(item.graphId)!,
            operations: item.operations as AtomicOperationInGraph[],
        }))
        const undoRef = applyBatches(r2.registry, undoRefBatches, { executedAt: TEST_NOW })
        expect(undoRef.validation.valid).toBe(true)
        expect(labelsOf(undoRef.registry)).toEqual(['NEW', 'NEW'])

        const undoSourceBatches: OperationBatch[] = r1.reversalBatches.map((item) => ({
            kind: 'inGraph',
            graph: r1.registry.get(item.graphId)!,
            operations: item.operations as AtomicOperationInGraph[],
        }))
        const undoSource = applyBatches(undoRef.registry, undoSourceBatches, { executedAt: TEST_NOW })
        expect(undoSource.validation.valid).toBe(true)
        expect(labelsOf(undoSource.registry)).toEqual(['a', 'a'])
    })

    test('跨图引用更新不穿透源图，撤销仅恢复本图', () => {
        const ROOT = 'cross-root' as GraphId
        const CHILD = 'cross-child' as GraphId
        const sourceNode = createNode({ id: 'src' as NodeId, graphId: ROOT, label: 'b' })
        const refNode = createNode({
            id: 'r' as NodeId,
            graphId: CHILD,
            role: 'reference',
            referenceKind: 'communication',
            sourceGraphId: ROOT,
            sourceNodeId: 'src' as NodeId,
            label: 'b',
        })
        const rootGraph = assembleGraph({ id: ROOT, nodes: [sourceNode], edges: [] })
        const childGraph = assembleGraph({
            id: CHILD,
            kind: 'subgraph',
            parentGraphId: ROOT,
            ownerNodeId: 'src' as NodeId,
            nodes: [refNode],
            edges: [],
        })

        const result = applyBatches(
            makeRegistry(rootGraph, childGraph),
            [
                {
                    kind: 'inGraph',
                    graph: childGraph,
                    operations: [{ type: 'update_node', node: { ...refNode, label: 'changed' } }],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.registry.get(CHILD)!.nodes[0]!.label).toBe('changed')
        expect(result.registry.get(ROOT)!.nodes[0]!.label).toBe('b')
        expect(result.reversalBatches.every((item) => item.graphId === CHILD)).toBe(true)

        const undoBatches: OperationBatch[] = result.reversalBatches.map((item) => ({
            kind: 'inGraph',
            graph: result.registry.get(item.graphId)!,
            operations: item.operations as AtomicOperationInGraph[],
        }))
        const undone = applyBatches(result.registry, undoBatches, { executedAt: TEST_NOW })
        expect(undone.validation.valid).toBe(true)
        expect(undone.registry.get(CHILD)!.nodes[0]!.label).toBe('b')
        expect(undone.registry.get(ROOT)!.nodes[0]!.label).toBe('b')
    })
})
