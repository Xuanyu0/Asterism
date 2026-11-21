/**
 * 数据完整性异常的开发者通道报告（浏览器 console，用户默认不可见）统一落点。
 */

import type { GraphId, ValidationResult } from '@my-project/graph-engine'

/** 开发者通道统一前缀。所有数据完整性异常报告以此开头，便于在 console 中过滤检索。 */
export const DATA_INTEGRITY_PREFIX = '[data-integrity]'

/**
 * 数据损坏报告（开发者通道）：持久化图谱 JSON 反序列化失败时调用。
 *
 * @param graphId - 损坏图谱的 ID（报告中的 targetId）
 * @param context - [可选] 报告场景补充说明（如"已跳过加载"）
 */
export function reportCorruptedGraph(graphId: GraphId, context?: string): void {
    const suffix = context ? `，${context}` : ''
    console.warn(
        `${DATA_INTEGRITY_PREFIX} [CORRUPTED_GRAPH] 图谱 "${graphId}" 持久化数据损坏（JSON 解析失败）${suffix}`,
    )
}

/**
 * 持久化介质不可用报告（开发者通道）。介质枚举失败、无法列出图谱时调用。
 *
 * @remarks
 * "介质不可用"与"没有数据"必须可区分：调用方据本报告中止流程，
 * 不得把读不到降级为空结果（用户会以为数据丢失）。
 *
 * @param context - 报告场景（调用方函数名）
 */
export function reportStorageUnavailable(context: string): void {
    console.warn(`${DATA_INTEGRITY_PREFIX} [STORAGE_UNAVAILABLE] ${context}：持久化介质不可用，无法枚举图谱`)
}

/**
 * 注册表体检失败报告（开发者通道）。启动全量校验（乐观模型 base case）发现注册表违规时调用。
 *
 * @remarks
 * 本报告把归因明确指向既有坏数据，而非本次写入。
 *
 * 措辞刻意保持"介质中立"（写"本应用在浏览器中的本地数据"而非 `localStorage`）：
 * 图数据落 IndexedDB、视图状态留 localStorage，双介质并存。若点名 `localStorage`，
 * 指引既不完整（IndexedDB 里的坏数据清不掉）又过度（视图状态无需清），故本文案无需再改。
 *
 * 不推荐先导出备份：结构损坏时导出可能产出不完整副本（缺图比失败更危险）。
 * 需要保留时由用户自行在开发者工具中整块备份原始存储。
 *
 * @param result - validateRegistry 的失败结果（issues 中每条为一条违规）
 */
export function reportRegistryInvalid(result: ValidationResult): void {
    const shown = result.issues.slice(0, 5)
    const sample = shown.map((issue) => (issue.targetId ? `${issue.code}(${issue.targetId})` : issue.code)).join('、')
    const truncated = result.issues.length > shown.length ? `（仅示前 ${shown.length} 条）` : ''
    console.error(
        `${DATA_INTEGRITY_PREFIX} [REGISTRY_INVALID] 注册表体检发现 ${result.issues.length} 条违规${truncated}：${sample}。建议清空本应用在浏览器中的本地数据后重新初始化；注意，丢失的数据无法找回。`,
    )
}

/**
 * 工具 handler 事件处理拒绝（rejected promise）报告（开发者通道）。
 *
 * @remarks
 * 工具 handler 异步化后异常不再同步抛出，事件转发方须捕获 promise 拒绝并归到这里，
 * 否则异常静默丢失（违背"不准任何形式的静默退出"）。
 *
 * @param toolId - 转发时活跃的工具标识
 * @param error - handler 拒绝的原因
 */
export function reportToolHandlerRejection(toolId: string, error: unknown): void {
    console.error(
        `${DATA_INTEGRITY_PREFIX} [TOOL_HANDLER_REJECTED] 工具 "${toolId}" 的事件处理抛出了未捕获异常：`,
        error,
    )
}
