/**
 * 工具栏配置的表结构与单例一致性测试。
 *
 * @remarks
 * 绑定表归入族级 config 后，逐条目校验 `bindings()` 含 “顶层工具” 表、`tool()` 返回懒单例、
 * Map 键与 `tool().id` 一致；另校验认知工具不混入工具栏。
 */

import { toolbarConfig } from './config'
import { TOP_TOOL } from '../../types'

// 工具构造时调用 useRenderer；jsdom 无 Cytoscape 容器，拦截为 no-op。
vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: vi.fn(),
        getNodePosition: vi.fn(),
        animateNodePosition: vi.fn(),
        stopNodeAnimation: vi.fn(),
        declareStyles: vi.fn(),
    }),
}))

describe('toolbarConfig', () => {
    test('键与 tool().id 一致', () => {
        for (const [id, entry] of toolbarConfig) {
            expect(entry.handler().id).toBe(id)
        }
    })

    test('tool() 返回懒单例（两次调用同一对象）', () => {
        for (const [, entry] of toolbarConfig) {
            expect(entry.handler()).toBe(entry.handler())
        }
    })

    test('bindings() 含顶层工具表且非空', () => {
        for (const [, entry] of toolbarConfig) {
            const table = entry.bindings()
            expect(table.has(TOP_TOOL)).toBe(true)
            expect(table.get(TOP_TOOL)!.length).toBeGreaterThan(0)
        }
    })

    test('认知工具不出现在工具栏', () => {
        expect(toolbarConfig.has('deconstruct')).toBe(false)
    })

    test('折叠工具保留但入口隐藏', () => {
        const fold = toolbarConfig.get('fold')
        expect(fold).toBeDefined()
        expect(fold!.visible).toBe(false)
        expect(fold!.bindings().get(TOP_TOOL)).toHaveLength(1)
    })
})
