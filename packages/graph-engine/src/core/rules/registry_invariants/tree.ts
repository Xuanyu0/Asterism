/**
 * 树级注册表不变量规则声明。
 *
 * @remarks
 * 树级 = 只依赖单棵树内部数据即可判定；与森林级（命题判定需要树外数据，见 forest.ts）相对。
 * 本文件声明两条规则，各自对应一个不变量、只产一个码；同一不变量的两个成因**共用一码**，
 * 靠 message 区分：
 * 1. 树的定义：`parentGraphId` 关系必须在注册表上构成森林 ⟺ 每个图都能沿 `parentGraphId`
 *    回溯到唯一根；成因：父链外指（父图不在注册表）/ 父链成环。
 * 2. 引用可解析：节点的引用必须解析到存在的目标；成因：目标图缺失 / 目标节点缺失。
 *
 * 跨树情形不在本文件判定（目标图在注册表但属另一棵树 → 归森林级），同一违规只产一个码。
 * 本文件只声明规则（check 函数 + TREE_RULES 列表），不实现执行循环——
 * 遍历执行统一由 registry_validator.ts 的 validateRegistry 负责。
 *
 * 恒跑：树级不变量不提供任何规则开关 / 校验档位 / 布尔旁路参数，不受 applyBatch 的
 * skipValidate 影响（与森林级 / 硬性 STRUCTURAL_RULES 的「缺席配置面」一致）。
 */

import type { GraphData, GraphId, GraphRegistry, NodeData, NodeId } from '../../../types/graph_data'
import type { ValidationIssue } from '../../../types/validation'

import type { RegistryTreeIndex } from './registry_tree_index'
import { resolutionOf } from './registry_tree_index'

// ═══════════ 规则注册列表 ═══════════

/**
 * 树级不变量规则注册列表。registry_validator.ts 遍历本列表时**无条件执行**
 * （不查询任何开关表，缺席配置面）。每个元素的 code = 该规则实际产出的唯一码。
 */
export const TREE_RULES: Array<{
    code: string
    check: (registry: GraphRegistry, treeIndex: RegistryTreeIndex, graph: GraphData) => ValidationIssue[]
}> = [
    { code: 'GRAPH_ROOT_UNRESOLVABLE', check: validateGraphParentIntegrity },
    { code: 'TREE_REFERENCE_UNRESOLVABLE', check: validateTreeReferences },
]

// ═══════════ 规则函数 ═══════════

/**
 * 树级不变量：`parentGraphId` 关系必须在注册表上构成森林 ⟺ 每个图都能沿 `parentGraphId` 回溯到唯一根。
 *
 * @remarks
 * 消费 `buildRegistryTreeIndex` 预计算的根解析结局：`resolved` → 通过；`cycle` / `missing-graph-in-chain`
 * 均产一条 `GRAPH_ROOT_UNRESOLVABLE`（同一命题为假的两个见证），message 按成因区分：
 * - 父链外指（某级父图不在注册表）：message 含该缺失父图 id 与「无法解析到根」；
 * - 父链成环（回溯再次访问已访问图）：message 含「成环」与「无法解析到根」。
 *
 * @param registry - 后置注册表（根解析结局已由 treeIndex 提供，本规则不直接读它）
 * @param treeIndex - 预计算的「图 → 根解析结局」索引
 * @param graph - 待校验的图
 * @returns 可解析到根时为空数组；否则一条 GRAPH_ROOT_UNRESOLVABLE error issue
 */
export function validateGraphParentIntegrity(
    registry: GraphRegistry,
    treeIndex: RegistryTreeIndex,
    graph: GraphData,
): ValidationIssue[] {
    const outcome = resolutionOf(treeIndex, graph.id)
    if (outcome.kind === 'resolved') return []

    const message =
        outcome.kind === 'cycle'
            ? `图 ${graph.id} 的 parentGraphId 链成环，无法解析到根。`
            : `图 ${graph.id} 的父图 ${outcome.missingGraphId} 不在注册表中，无法解析到根。`

    return [
        {
            severity: 'error',
            code: 'GRAPH_ROOT_UNRESOLVABLE',
            message,
            targetType: 'graph',
            targetId: graph.id,
        },
    ]
}

/**
 * 树级不变量：节点的引用必须解析到存在的目标。
 *
 * @remarks
 * 目标映射与 forest.ts 的私有 resolveTargetGraphId 同口径：
 * - 引用节点：目标图 `sourceGraphId`、目标节点 `sourceNodeId`；
 * - 抽象知识节点：目标图 `childGraphId`、无目标节点（子图不查节点）。
 *
 * 两种成因共用 TREE_REFERENCE_UNRESOLVABLE 一码，靠 message 区分：
 * - 目标图缺失（引用无法解析）：message 含源图 id / 肇事节点 id / 目标图 id；
 * - 目标节点缺失：message 另含缺失节点 id。
 *
 * @param registry - 后置注册表，提供引用目标图 / 目标节点
 * @param treeIndex - 预计算的「图 → 根解析结局」索引（引用可解析性只看目标是否存在，本规则不用它，
 *   保留中间位置参数以统一规则签名）
 * @param graph - 待校验的源图
 * @returns 引用全部可解析时为空数组；否则每条失败产生一条 TREE_REFERENCE_UNRESOLVABLE error issue
 */
export function validateTreeReferences(
    registry: GraphRegistry,
    treeIndex: RegistryTreeIndex,
    graph: GraphData,
): ValidationIssue[] {
    const issues: ValidationIssue[] = []

    for (const node of graph.nodes) {
        const targetGraphId = resolveTargetGraphId(node)
        if (targetGraphId === undefined) continue

        const targetGraph = registry.get(targetGraphId)
        if (!targetGraph) {
            issues.push({
                severity: 'error',
                code: 'TREE_REFERENCE_UNRESOLVABLE',
                message: `图 ${graph.id} 的节点 ${node.id} 引用的目标图 ${targetGraphId} 不在注册表中，引用无法解析。`,
                targetType: 'graph',
                targetId: graph.id,
            })
            continue
        }

        const targetNodeId = resolveTargetNodeId(node)
        if (targetNodeId === undefined) continue

        if (!targetGraph.nodes.some((n) => n.id === targetNodeId)) {
            issues.push({
                severity: 'error',
                code: 'TREE_REFERENCE_UNRESOLVABLE',
                message: `图 ${graph.id} 的节点 ${node.id} 引用的目标节点 ${targetNodeId} 在目标图 ${targetGraphId} 中不存在，引用无法解析。`,
                targetType: 'graph',
                targetId: graph.id,
            })
        }
    }

    return issues
}

// ═══════════ 私有辅助 ═══════════

/** 取节点引用到的目标图 id：引用节点取 sourceGraphId，抽象知识节点取 childGraphId。 */
function resolveTargetGraphId(node: NodeData): GraphId | undefined {
    if (node.role === 'reference') {
        return node.sourceGraphId
    }

    return node.childGraphId
}

/** 取节点引用到的目标节点 id：仅引用节点有目标节点；抽象知识节点的子图不查节点。 */
function resolveTargetNodeId(node: NodeData): NodeId | undefined {
    return node.role === 'reference' ? node.sourceNodeId : undefined
}
