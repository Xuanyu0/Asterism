/**
 * 注册表级（森林级 + 树级）不变量测试：引用不得跨树 + 悬空 / 孤儿 / 环 + 全量作用域 + 口径边界。
 *
 * 跨树 / 悬空 / 孤儿 / 环经 applyBatches 黑盒校验（规则本体未从 index 导出）；
 * validateRegistry 作为公开入口的直接体检。
 */

import type { GraphData, GraphId, GraphRegistry, NodeId } from '../../../src/types/graph_data'
import type { AtomicOperationInGraph } from '../../../src/types/atomic_operations'

import { applyBatches } from '../../../src/core/apply_batches'
import { validateRegistry } from '../../../src/core/rules/registry_validator'
import { createNode, assembleGraph } from '../../test_case_factory'

const TEST_NOW = '2026-01-01T00:00:00.000Z'

const CROSS_TREE = 'CROSS_TREE_REFERENCE_FORBIDDEN'

function makeRegistry(...graphs: GraphData[]): GraphRegistry {
    return new Map(graphs.map((g) => [g.id, g]))
}

function addNodeOp(id: string, graphId: GraphId): AtomicOperationInGraph {
    return { type: 'add_node', node: createNode({ id: id as NodeId, graphId }) }
}

/** rootA 的引用节点指向另一棵树的 rootB。 */
function makeCrossTreePair(): { rootA: GraphData; rootB: GraphData } {
    const rootA = assembleGraph({
        id: 'root-a' as GraphId,
        nodes: [
            createNode({ id: 'a1' as NodeId, graphId: 'root-a' as GraphId }),
            createNode({
                id: 'a-ref' as NodeId,
                graphId: 'root-a' as GraphId,
                role: 'reference',
                referenceKind: 'heuristic',
                sourceGraphId: 'root-b' as GraphId,
                sourceNodeId: 'b1' as NodeId,
            }),
        ],
        edges: [],
    })

    const rootB = assembleGraph({
        id: 'root-b' as GraphId,
        nodes: [createNode({ id: 'b1' as NodeId, graphId: 'root-b' as GraphId })],
        edges: [],
    })

    return { rootA, rootB }
}

// ═══════════ 跨树引用被拒（两条路径） ═══════════

describe('森林级不变量：跨树引用整批丢弃', () => {
    test('跨树 sourceGraphId：校验失败、注册表与入参同一引用、逆元清空', () => {
        const { rootA, rootB } = makeCrossTreePair()
        const registry = makeRegistry(rootA, rootB)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: rootA, operations: [addNodeOp('a2', rootA.id)] }],
            {
                executedAt: TEST_NOW,
            },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 整批丢弃：与入参同一引用
        expect(result.reversalBatches).toHaveLength(0)

        const issue = result.validation.issues.find((i) => i.code === CROSS_TREE)
        // issue 指明肇事对象：源图 id / 肇事节点 id / 目标图 id
        expect(issue).toMatchObject({ severity: 'error', targetType: 'graph', targetId: 'root-a' })
        expect(issue!.message).toContain('a-ref')
        expect(issue!.message).toContain('root-b')
    })

    test('跨树 childGraphId：校验失败、注册表不变', () => {
        const rootA = assembleGraph({
            id: 'root-a' as GraphId,
            nodes: [
                createNode({ id: 'abs-a' as NodeId, graphId: 'root-a' as GraphId, childGraphId: 'root-b' as GraphId }),
            ],
            edges: [],
        })
        const rootB = assembleGraph({
            id: 'root-b' as GraphId,
            nodes: [createNode({ id: 'b1' as NodeId, graphId: 'root-b' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(rootA, rootB)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: rootA, operations: [addNodeOp('a2', rootA.id)] }],
            {
                executedAt: TEST_NOW,
            },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        const issue = result.validation.issues.find((i) => i.code === CROSS_TREE)
        expect(issue).toMatchObject({ targetId: 'root-a' })
        expect(issue!.message).toContain('abs-a')
        expect(issue!.message).toContain('root-b')
    })

    test('graphLevel 批作用域：add_graph 引入的图被后续图内批写入跨树引用 → 被拒', () => {
        const rootB = assembleGraph({
            id: 'root-b' as GraphId,
            nodes: [createNode({ id: 'b1' as NodeId, graphId: 'root-b' as GraphId })],
            edges: [],
        })
        const otherRoot = assembleGraph({
            id: 'other-root' as GraphId,
            nodes: [createNode({ id: 'o1' as NodeId, graphId: 'other-root' as GraphId })],
            edges: [],
        })

        // 新建子图挂在 rootB 树下（add_graph 只收空图）
        const emptyChild = assembleGraph({
            id: 'new-child' as GraphId,
            kind: 'subgraph',
            parentGraphId: rootB.id,
            nodes: [],
            edges: [],
        })

        const registry = makeRegistry(rootB, otherRoot)

        // 图内批向新子图写入引用另一棵树 other-root 的节点
        const result = applyBatches(
            registry,
            [
                { kind: 'graphLevel', operations: [{ type: 'add_graph', graph: emptyChild }] },
                {
                    kind: 'inGraph',
                    graph: emptyChild,
                    operations: [
                        {
                            type: 'add_node',
                            node: createNode({
                                id: 'nc-ref' as NodeId,
                                graphId: 'new-child' as GraphId,
                                role: 'reference',
                                referenceKind: 'heuristic',
                                sourceGraphId: 'other-root' as GraphId,
                                sourceNodeId: 'o1' as NodeId,
                            }),
                        },
                    ],
                },
            ],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        const issue = result.validation.issues.find((i) => i.code === CROSS_TREE)
        expect(issue).toMatchObject({ targetId: 'new-child' })
        expect(issue!.message).toContain('nc-ref')
        expect(issue!.message).toContain('other-root')
    })
})

// ═══════════ 同树跨子图引用放行 ═══════════

describe('森林级不变量：同树不误报', () => {
    test('同一根下两个子图互相引用：通过', () => {
        const root = assembleGraph({ id: 'tree-root' as GraphId, nodes: [], edges: [] })

        const sub1 = assembleGraph({
            id: 'sub-1' as GraphId,
            kind: 'subgraph',
            parentGraphId: root.id,
            nodes: [
                createNode({ id: 's1-know' as NodeId, graphId: 'sub-1' as GraphId }),
                // sourceGraphId 路径：引用兄弟子图 sub-2 的节点
                createNode({
                    id: 's1-ref' as NodeId,
                    graphId: 'sub-1' as GraphId,
                    role: 'reference',
                    referenceKind: 'heuristic',
                    sourceGraphId: 'sub-2' as GraphId,
                    sourceNodeId: 's2-know' as NodeId,
                }),
                // childGraphId 路径：抽象节点指向自己的子图 sub-2
                createNode({ id: 's1-abs' as NodeId, graphId: 'sub-1' as GraphId, childGraphId: 'sub-2' as GraphId }),
            ],
            edges: [],
        })

        const sub2 = assembleGraph({
            id: 'sub-2' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'sub-1' as GraphId,
            nodes: [createNode({ id: 's2-know' as NodeId, graphId: 'sub-2' as GraphId })],
            edges: [],
        })

        const registry = makeRegistry(root, sub1, sub2)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: sub1, operations: [addNodeOp('s1-new', sub1.id)] }],
            {
                executedAt: TEST_NOW,
            },
        )

        expect(result.validation.valid).toBe(true)
        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(false)
    })
})

// ═══════════ 全量作用域：未触碰的坏图同样被拒 ═══════════

describe('森林级不变量：全量作用域', () => {
    test('registry 中预先存在的跨树坏图未被本批触碰：全量作用域下该批被拒', () => {
        const { rootA, rootB } = makeCrossTreePair()
        const good = assembleGraph({
            id: 'good-root' as GraphId,
            nodes: [createNode({ id: 'g1' as NodeId, graphId: 'good-root' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(rootA, rootB, good)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: good, operations: [addNodeOp('g2', good.id)] }],
            {
                executedAt: TEST_NOW,
            },
        )

        // 本批未触碰 rootA（跨树坏图），但全量扫描发现 → 该批被拒、注册表不变
        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(true)
    })
})

// ═══════════ 恒跑：不受 skipValidate 影响 ═══════════

describe('森林级不变量：恒跑', () => {
    test('skipValidate: true 时跨树引用仍被拒', () => {
        const { rootA, rootB } = makeCrossTreePair()
        const registry = makeRegistry(rootA, rootB)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: rootA, operations: [addNodeOp('a2', rootA.id)] }],
            {
                executedAt: TEST_NOW,
                skipValidate: true,
            },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(true)
    })
})

// ═══════════ 口径边界：森林不误报，改由树级判定 ═══════════

describe('森林级不变量：链 / 目标不可解析不误报', () => {
    test('祖先图不在 registry：森林规则不误报，树级结构规则报 GRAPH_ROOT_UNRESOLVABLE', () => {
        const orphan = assembleGraph({
            id: 'orphan' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'ghost-parent' as GraphId, // 祖先缺失 → 根不可解析
            nodes: [
                createNode({
                    id: 'o-ref' as NodeId,
                    graphId: 'orphan' as GraphId,
                    role: 'reference',
                    referenceKind: 'heuristic',
                    sourceGraphId: 'other-root' as GraphId,
                    sourceNodeId: 'x' as NodeId,
                }),
            ],
            edges: [],
        })
        const otherRoot = assembleGraph({
            id: 'other-root' as GraphId,
            nodes: [createNode({ id: 'x' as NodeId, graphId: 'other-root' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(orphan, otherRoot)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: orphan, operations: [addNodeOp('o2', orphan.id)] }],
            {
                executedAt: TEST_NOW,
            },
        )

        // 森林规则因根不可解析而不判定（不误报跨树）
        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(false)
        // 树级结构规则判定根不可解析（成因：父链外指）
        expect(result.validation.valid).toBe(false)
        const structureIssue = result.validation.issues.find((i) => i.code === 'GRAPH_ROOT_UNRESOLVABLE')
        expect(structureIssue).toBeDefined()
        expect(structureIssue!.message).toContain('ghost-parent')
        expect(structureIssue!.message).toContain('无法解析到根')
    })

    test('引用目标图不在 registry：森林规则不误报，树级引用规则报 TREE_REFERENCE_UNRESOLVABLE', () => {
        const rootA = assembleGraph({
            id: 'root-a' as GraphId,
            nodes: [
                createNode({
                    id: 'a-ref' as NodeId,
                    graphId: 'root-a' as GraphId,
                    role: 'reference',
                    referenceKind: 'heuristic',
                    sourceGraphId: 'missing-root' as GraphId, // 目标不在 registry
                    sourceNodeId: 'm1' as NodeId,
                }),
            ],
            edges: [],
        })
        const registry = makeRegistry(rootA)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: rootA, operations: [addNodeOp('a2', rootA.id)] }],
            {
                executedAt: TEST_NOW,
            },
        )

        // 森林规则因目标根不可解析而不判定（不误报跨树）
        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(false)
        // 悬空引用只产树级码（成因：目标图缺失）
        expect(result.validation.valid).toBe(false)
        const refIssue = result.validation.issues.find((i) => i.code === 'TREE_REFERENCE_UNRESOLVABLE')
        expect(refIssue).toBeDefined()
        expect(refIssue!.message).toContain('a-ref')
        expect(refIssue!.message).toContain('missing-root')
    })
})

// ═══════════ 码职责切分：跨树只产森林码 ═══════════

describe('森林级 / 树级职责切分', () => {
    test('跨树引用只产森林码（不含 TREE_REFERENCE_*）', () => {
        const { rootA, rootB } = makeCrossTreePair()
        const registry = makeRegistry(rootA, rootB)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: rootA, operations: [addNodeOp('a2', rootA.id)] }],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(true)
        expect(result.validation.issues.some((i) => i.code.startsWith('TREE_REFERENCE_'))).toBe(false)
    })
})

// ═══════════ 树级不变量：结构完整性 ═══════════

describe('树级不变量：结构完整性', () => {
    test('add_graph 挂到不存在的 parentGraphId：整批丢弃 + GRAPH_ROOT_UNRESOLVABLE（message 含缺失父图 id）', () => {
        const parent = assembleGraph({
            id: 'p-root' as GraphId,
            nodes: [createNode({ id: 'p1' as NodeId, graphId: 'p-root' as GraphId })],
            edges: [],
        })
        const orphanChild = assembleGraph({
            id: 'orphan-child' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'ghost-parent' as GraphId,
            nodes: [],
            edges: [],
        })
        const registry = makeRegistry(parent)

        const result = applyBatches(
            registry,
            [{ kind: 'graphLevel', operations: [{ type: 'add_graph', graph: orphanChild }] }],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry) // 整批丢弃
        const issue = result.validation.issues.find((i) => i.code === 'GRAPH_ROOT_UNRESOLVABLE')
        expect(issue).toBeDefined()
        expect(issue!.message).toContain('ghost-parent')
        expect(issue!.message).toContain('无法解析到根')
    })

    test('parentGraphId 成环：整批丢弃 + GRAPH_ROOT_UNRESOLVABLE（不死循环，message 含成环）', () => {
        const a = assembleGraph({
            id: 'cyc-a' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'cyc-b' as GraphId,
            nodes: [createNode({ id: 'a1' as NodeId, graphId: 'cyc-a' as GraphId })],
            edges: [],
        })
        const b = assembleGraph({
            id: 'cyc-b' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'cyc-a' as GraphId,
            nodes: [createNode({ id: 'b1' as NodeId, graphId: 'cyc-b' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(a, b)

        const result = applyBatches(registry, [{ kind: 'inGraph', graph: a, operations: [addNodeOp('a2', a.id)] }], {
            executedAt: TEST_NOW,
        })

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        const issue = result.validation.issues.find((i) => i.code === 'GRAPH_ROOT_UNRESOLVABLE')
        expect(issue).toBeDefined()
        expect(issue!.message).toContain('成环')
        expect(issue!.message).toContain('无法解析到根')
    })

    test('挂在环外的图同样被判不可解析：a → b → c → b 中 a 也产 GRAPH_ROOT_UNRESOLVABLE', () => {
        const a = assembleGraph({
            id: 'cyc-tail-a' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'cyc-tail-b' as GraphId, // a 挂在环外，父链进入 b ↔ c 环
            nodes: [createNode({ id: 'ta1' as NodeId, graphId: 'cyc-tail-a' as GraphId })],
            edges: [],
        })
        const b = assembleGraph({
            id: 'cyc-tail-b' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'cyc-tail-c' as GraphId,
            nodes: [createNode({ id: 'tb1' as NodeId, graphId: 'cyc-tail-b' as GraphId })],
            edges: [],
        })
        const c = assembleGraph({
            id: 'cyc-tail-c' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'cyc-tail-b' as GraphId,
            nodes: [createNode({ id: 'tc1' as NodeId, graphId: 'cyc-tail-c' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(a, b, c)

        const result = applyBatches(registry, [{ kind: 'inGraph', graph: a, operations: [addNodeOp('ta2', a.id)] }], {
            executedAt: TEST_NOW,
        })

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        // a 自身不在环上：旧「回溯回到自身才算环」口径会漏判 → 一并断言 a 不遗漏
        const aIssue = result.validation.issues.find(
            (i) => i.code === 'GRAPH_ROOT_UNRESOLVABLE' && i.targetId === 'cyc-tail-a',
        )
        expect(aIssue).toBeDefined()
        expect(aIssue!.message).toContain('成环')
    })
})

// ═══════════ 树级不变量：引用目标节点不存在 ═══════════

describe('树级不变量：引用目标节点不存在', () => {
    test('sourceGraphId 在注册表、sourceNodeId 不存在：整批丢弃 + TREE_REFERENCE_UNRESOLVABLE（message 含缺失节点 id）', () => {
        // 同树两兄弟子图：目标图存在、目标节点缺失 → 只产树级节点码（非跨树）
        const root = assembleGraph({ id: 'node-root' as GraphId, nodes: [], edges: [] })
        const sub1 = assembleGraph({
            id: 'node-sub-1' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'node-root' as GraphId,
            nodes: [
                createNode({
                    id: 'ns1-ref' as NodeId,
                    graphId: 'node-sub-1' as GraphId,
                    role: 'reference',
                    referenceKind: 'heuristic',
                    sourceGraphId: 'node-sub-2' as GraphId,
                    sourceNodeId: 'missing-node' as NodeId,
                }),
            ],
            edges: [],
        })
        const sub2 = assembleGraph({
            id: 'node-sub-2' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'node-root' as GraphId,
            nodes: [createNode({ id: 'ns2-know' as NodeId, graphId: 'node-sub-2' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(root, sub1, sub2)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: sub1, operations: [addNodeOp('ns1-new', sub1.id)] }],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        expect(result.registry).toBe(registry)
        const issue = result.validation.issues.find((i) => i.code === 'TREE_REFERENCE_UNRESOLVABLE')
        expect(issue).toBeDefined()
        // 成因（目标节点缺失）：message 含源图 id / 肇事节点 id / 目标图 id / 缺失节点 id
        expect(issue!.message).toContain('node-sub-1')
        expect(issue!.message).toContain('ns1-ref')
        expect(issue!.message).toContain('node-sub-2')
        expect(issue!.message).toContain('missing-node')
        expect(result.validation.issues.some((i) => i.code === CROSS_TREE)).toBe(false)
    })

    test('childGraphId 指向不存在的图：整批丢弃 + TREE_REFERENCE_UNRESOLVABLE（message 含目标图 id）', () => {
        const rootA = assembleGraph({
            id: 'child-miss-root' as GraphId,
            nodes: [
                createNode({
                    id: 'cm-abs' as NodeId,
                    graphId: 'child-miss-root' as GraphId,
                    childGraphId: 'child-missing' as GraphId,
                }),
            ],
            edges: [],
        })
        const registry = makeRegistry(rootA)

        const result = applyBatches(
            registry,
            [{ kind: 'inGraph', graph: rootA, operations: [addNodeOp('cm-new', rootA.id)] }],
            { executedAt: TEST_NOW },
        )

        expect(result.validation.valid).toBe(false)
        const issue = result.validation.issues.find((i) => i.code === 'TREE_REFERENCE_UNRESOLVABLE')
        expect(issue).toBeDefined()
        expect(issue!.message).toContain('cm-abs')
        expect(issue!.message).toContain('child-missing')
    })
})

// ═══════════ validateRegistry ═══════════

describe('validateRegistry', () => {
    test('合法注册表：valid true', () => {
        const root = assembleGraph({ id: 'vr-root' as GraphId, nodes: [], edges: [] })
        const sub = assembleGraph({
            id: 'vr-sub' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'vr-root' as GraphId,
            nodes: [createNode({ id: 'vr-n' as NodeId, graphId: 'vr-sub' as GraphId })],
            edges: [],
        })
        const registry = makeRegistry(root, sub)

        const result = validateRegistry(registry)

        expect(result.valid).toBe(true)
        expect(result.issues).toHaveLength(0)
    })

    test('含违规注册表：valid false，issues 覆盖树级 + 森林级', () => {
        const { rootA, rootB } = makeCrossTreePair() // 森林级：跨树
        const orphan = assembleGraph({
            id: 'vr-orphan' as GraphId,
            kind: 'subgraph',
            parentGraphId: 'vr-ghost' as GraphId,
            nodes: [],
            edges: [],
        }) // 树级：孤儿
        const registry = makeRegistry(rootA, rootB, orphan)

        const result = validateRegistry(registry)

        expect(result.valid).toBe(false)
        expect(result.issues.some((i) => i.code === CROSS_TREE)).toBe(true)
        expect(result.issues.some((i) => i.code === 'GRAPH_ROOT_UNRESOLVABLE')).toBe(true)
    })

    test('不修改入参注册表（同一引用）', () => {
        const { rootA, rootB } = makeCrossTreePair()
        const registry = makeRegistry(rootA, rootB)
        const snapshot = new Map(registry)

        validateRegistry(registry)

        expect(registry.size).toBe(snapshot.size)
        for (const [id, graph] of snapshot) {
            expect(registry.get(id)).toBe(graph)
        }
    })
})
