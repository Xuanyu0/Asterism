/**
 * 森林级注册表不变量规则声明。
 *
 * @remarks
 * 森林级 = 命题判定需要**树外数据**（目标在其他树 / 目标不在 registry）；与树级
 * （只依赖单棵树内部数据即可判定）相对。本文件只声明森林级规则：
 * 引用目标必须与源图同树。树级规则见 `tree.ts`。
 * 本文件只声明规则（check 函数 + FOREST_RULES 列表），不实现执行循环——
 * 遍历执行统一由 registry_validator.ts 的 validateRegistry 负责。
 *
 * 无开关：森林级不变量**恒跑**，不提供任何规则开关 / 校验档位 / 布尔旁路参数，
 * 不受 applyBatch 的 skipValidate 影响（与硬性 STRUCTURAL_RULES 的「缺席配置面」一致）。
 */

import type { GraphData, GraphId, GraphRegistry, NodeData } from '../../../types/graph_data'
import type { ValidationIssue } from '../../../types/validation'

import type { RegistryTreeIndex } from './registry_tree_index'
import { resolutionOf } from './registry_tree_index'

// ═══════════ 规则注册列表 ═══════════

/**
 * 森林级不变量规则注册列表。registry_validator.ts 遍历本列表时**无条件执行**
 * （不查询任何开关表，缺席配置面）——森林级不变量恒跑，不受 applyBatch 的 skipValidate 影响。
 */
export const FOREST_RULES: Array<{
    code: string
    check: (registry: GraphRegistry, treeIndex: RegistryTreeIndex, graph: GraphData) => ValidationIssue[]
}> = [{ code: 'CROSS_TREE_REFERENCE_FORBIDDEN', check: validateCrossTreeReferences }]

// ═══════════ 规则函数 ═══════════

/**
 * 森林级不变量：引用目标必须与源图同树。
 *
 * @remarks
 * 判定口径（唯一）：由节点 `sourceGraphId` / `childGraphId` 解析出的目标图 T，与源图 G 各自
 * 的根图谱（`buildRegistryTreeIndex` 预计算的根归属）都能解析出、且相等，才算通过；只要有一边
 * 解析不出（祖先缺失 / 目标图不在 registry / 链成环），即**不判定、不报错**——无法得出可靠结论
 * 时不得误报（误报会阻断合法写入）。真正指向森林之外的悬空引用由树级规则 `TREE_RULES`
 * （tree.ts）判定，本规则不覆盖。
 *
 * 同树内跨子图谱引用是「发散」的核心设计功能，必须继续被允许：只要两边根相同即通过。
 *
 * @param registry - 后置注册表（根归属已由 treeIndex 提供，本规则不直接读它）
 * @param treeIndex - 预计算的「图 → 根解析结局」索引，提供根归属
 * @param graph - 待校验的源图
 * @returns CROSS_TREE_REFERENCE_FORBIDDEN error issues
 */
export function validateCrossTreeReferences(
    registry: GraphRegistry,
    treeIndex: RegistryTreeIndex,
    graph: GraphData,
): ValidationIssue[] {
    const issues: ValidationIssue[] = []
    const sourceResolution = resolutionOf(treeIndex, graph.id)

    for (const node of graph.nodes) {
        const targetGraphId = resolveTargetGraphId(node)
        if (targetGraphId === undefined) continue

        const targetResolution = resolutionOf(treeIndex, targetGraphId)

        // 这段交给树级规则判定
        if (sourceResolution.kind !== 'resolved' || targetResolution.kind !== 'resolved') continue

        if (sourceResolution.rootId !== targetResolution.rootId) {
            issues.push({
                severity: 'error',
                code: 'CROSS_TREE_REFERENCE_FORBIDDEN',
                message: `节点 ${node.id} 的引用目标图 ${targetGraphId} 与源图 ${graph.id} 不属于同一棵根图谱树。`,
                // targetType / targetId 固定填源图：肇事对象是源图里那个越树的节点，
                // 但 ValidationTargetType 没有「节点所属图」的表达，故以源图为定位锚点。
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
