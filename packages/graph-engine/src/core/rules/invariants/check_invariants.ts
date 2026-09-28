/**
 * 图不变量校验的单一执行入口。
 *
 * @remarks
 * 判据三段式（区分轴 =「执行位置：谁在何时执行」，不是「重要性」）：
 * 1. 不变量：违反后**即行为异常或程序报错**（含静默降级 / 静默错算 / 静默丢弃）。
 *    住必经校验入口（Phase 1 操作前前提 + Phase 3 后置 + 注册表级），**恒跑无开关**，不可绕过。
 * 2. 语义规则：违反后软件不崩、数据仍可渲染可持久化，但偏离 L1 定义的**强语义**。
 *    引擎提供**可复用纯函数**（core/rules/semantic/），**由调用方按需调用**，义务在调用方，可具名显式绕过。
 * 3. 偏好：与 UX 强相关的**量级阈值**。经 preferences.ts 的开关表控制，可开关。
 *
 * 执行语义分两段：
 * 1. 硬性不变量（structural.ts 的 STRUCTURAL_RULES）：无条件执行、不查询任何开关表；
 * 2. 图不变量偏好（preferences.ts 的 PREFERENCE_RULES）：按偏好开关表执行，
 *    `table[code] ?? true` 缺省开启，可经 PreferenceRulesTable 选择性关闭。
 * 类别文件只声明规则（check 函数 + 规则列表），执行循环仅此一份。
 *
 * @param graph - 待校验的 GraphData
 * @param preferenceRulesTable - 偏好规则开关表（只作用于偏好规则，硬性规则不受其影响）
 * @returns 硬性 + 已开启偏好规则聚合出的全部 issues
 */

import type { GraphData } from '../../../types/graph_data'
import type { ValidationIssue } from '../../../types/validation'

import { STRUCTURAL_RULES } from './structural'
import { PREFERENCE_RULES } from './preferences'
import { DEFAULT_PREFERENCE_RULES_TABLE, type PreferenceRulesTable } from './preference_rules_table'

/**
 * 执行全部不变量校验：硬性恒跑 + 偏好按表。
 *
 * @param graph - 待校验的 GraphData
 * @param preferenceRulesTable - 偏好规则开关表，缺省 DEFAULT_PREFERENCE_RULES_TABLE（未显式设置的偏好规则默认开启）
 * @returns 聚合后的全部 issues
 */
export function checkInvariants(
    graph: GraphData,
    preferenceRulesTable: PreferenceRulesTable = DEFAULT_PREFERENCE_RULES_TABLE,
): ValidationIssue[] {
    const issues: ValidationIssue[] = []

    // 硬性不变量：无条件执行，不查表（缺席配置面）
    for (const rule of STRUCTURAL_RULES) {
        issues.push(...rule.check(graph))
    }

    // 偏好不变量：按偏好开关表执行，缺省开启
    for (const rule of PREFERENCE_RULES) {
        const enabled = preferenceRulesTable[rule.code] ?? true
        if (!enabled) continue

        issues.push(...rule.check(graph))
    }

    return issues
}
