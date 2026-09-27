/**
 * 对完整 GraphRegistry 做注册表体检。
 *
 * @remarks
 * 注册表体检是诊断 / 防御工具，供启动全量校验（乐观模型 base case）与前端写入口守卫使用。
 * 是注册表级（森林级 + 树级）不变量的唯一执行函数——增量写入口（`apply_batches.ts`）与启动
 * 校验共用它，避免校验逻辑分裂；与单图的 validateGraph 对称。
 *
 * 体分三步：先用 `buildRegistryTreeIndex` 对注册表预计算「图 → 根解析结局」一次，再依次跑
 * 森林级 / 树级规则循环（两级各自可见，不抹平进同一个循环）。注册表级不变量恒跑、无开关。
 *
 * @param registry - 待体检的 GraphRegistry（不修改）
 * @returns 校验结果（valid + issues）。
 */

import type { GraphRegistry } from '../../types/graph_data'
import type { ValidationIssue, ValidationResult } from '../../types/validation'

import { toValidationResult } from '../utils/validation_result'
import { FOREST_RULES } from './registry_invariants/forest'
import { buildRegistryTreeIndex } from './registry_invariants/registry_tree_index'
import { TREE_RULES } from './registry_invariants/tree'

export function validateRegistry(registry: GraphRegistry): ValidationResult {
    const treeIndex = buildRegistryTreeIndex(registry)
    const issues: ValidationIssue[] = []

    // 森林级：引用不得跨树（消费树结构索引的「根归属」）
    for (const rule of FOREST_RULES) {
        for (const graph of registry.values()) {
            issues.push(...rule.check(registry, treeIndex, graph))
        }
    }

    // 树级：结构完整性 + 引用可解析
    for (const rule of TREE_RULES) {
        for (const graph of registry.values()) {
            issues.push(...rule.check(registry, treeIndex, graph))
        }
    }

    return toValidationResult(issues)
}
