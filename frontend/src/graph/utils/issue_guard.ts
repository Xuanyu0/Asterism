/**
 * ComposeIssue 判定工具。
 *
 * @remarks
 * ComposeIssue → ValidationIssue 的映射在用例层完成（useGraphOperation.reportComposeValidation）。
 */

import type { ComposeIssue } from '@my-project/graph-engine'

/**
 * 判断 compose 层 issue 列表是否含 error 级问题。
 *
 * @remarks
 * 含 error 时操作不可提交，调用方应展示错误并阻断。
 */
export function hasErrors(issues: ComposeIssue[]): boolean {
    return issues.some((issue) => issue.severity === 'error')
}
