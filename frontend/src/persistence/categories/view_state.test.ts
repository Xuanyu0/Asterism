/**
 * categories/view_state.test.ts
 *
 * 功能：
 *     视图状态类别（单键 `view-state`）的单元测试。
 *     覆盖两字段各自往返、字段独立、单键约束、整条损坏与位置形状不符的回退。
 *
 * 规则：
 *     1. 隔离经 medium.resetMediumForTests；损坏 / 缺字段经 medium.writeString 注入，绕过类别序列化。
 *     2. 位置形状的校验以 JSON 可表达的值为限——NaN 无法进入 JSON，用 1e999 溢出成 Infinity 代表非有限数。
 */

import type { GraphId } from '@my-project/graph-engine'

import {
    clearLastActiveRootId,
    loadLastActiveRootId,
    loadNavCardPosition,
    saveLastActiveRootId,
    saveNavCardPosition,
} from '@/persistence'
import * as medium from '@/persistence/medium/local_storage'

describe('view_state 单键视图状态', () => {
    beforeEach(() => {
        medium.resetMediumForTests()
        vi.restoreAllMocks()
    })

    afterAll(() => {
        medium.resetMediumForTests()
    })

    test('saveLastActiveRootId → loadLastActiveRootId 往返', () => {
        saveLastActiveRootId('graph-alpha' as GraphId)

        expect(loadLastActiveRootId()).toBe('graph-alpha')
    })

    test('saveNavCardPosition → loadNavCardPosition 往返', () => {
        saveNavCardPosition({ x: 12.5, y: -3 })

        expect(loadNavCardPosition()).toEqual({ x: 12.5, y: -3 })
    })

    test('两字段独立：清 lastActiveRootId 不影响 navCardPosition，反之亦然', () => {
        saveLastActiveRootId('graph-a' as GraphId)
        saveNavCardPosition({ x: 10, y: 20 })

        clearLastActiveRootId()
        expect(loadLastActiveRootId()).toBeNull()
        expect(loadNavCardPosition()).toEqual({ x: 10, y: 20 })

        // 反向（读）：记录中无 navCardPosition 字段时，lastActiveRootId 仍可独立读出
        medium.writeString('view-state', JSON.stringify({ lastActiveRootId: 'graph-b' }))
        expect(loadLastActiveRootId()).toBe('graph-b')
        expect(loadNavCardPosition()).toBeNull()

        // 反向（写）：仅更新 navCardPosition 时，写回整条记录不得丢掉 lastActiveRootId
        saveNavCardPosition({ x: 30, y: 40 })
        expect(loadLastActiveRootId()).toBe('graph-b')
        expect(loadNavCardPosition()).toEqual({ x: 30, y: 40 })
    })

    test('单键：两字段合并存于 view-state（无独立的字段键）', () => {
        saveLastActiveRootId('graph-a' as GraphId)
        saveNavCardPosition({ x: 1, y: 2 })

        // 单键约束：枚举能力随图数据迁往 IndexedDB（local_storage 不再导出 listKeys），
        // 改以「字段键不存在 + 合体键存在且含两字段」断言单键方案
        expect(medium.readString('last-active-root-id')).toEqual({ ok: false, reason: 'missing' })
        expect(medium.readString('nav-card-position')).toEqual({ ok: false, reason: 'missing' })
        const stored = medium.readString('view-state')
        expect(stored.ok).toBe(true)
        if (stored.ok) {
            expect(JSON.parse(stored.value)).toMatchObject({
                lastActiveRootId: 'graph-a',
                navCardPosition: { x: 1, y: 2 },
            })
        }
    })

    test('整条记录损坏：非法 JSON → 两个读函数均返回 null 且不抛出', () => {
        medium.writeString('view-state', 'not-valid-json{{{')

        expect(() => loadLastActiveRootId()).not.toThrow()
        expect(() => loadNavCardPosition()).not.toThrow()
        expect(loadLastActiveRootId()).toBeNull()
        expect(loadNavCardPosition()).toBeNull()
    })

    test('navCardPosition 形状不符 / 非有限数 → null', () => {
        const malformed = [
            JSON.stringify({ navCardPosition: { x: 1 } }), // 缺 y
            '{"navCardPosition":{"x":1e999,"y":0}}', // x 溢出为 Infinity
            '{"navCardPosition":{"x":"5","y":"2"}}', // 数值位置给了字符串
            JSON.stringify({ navCardPosition: 'origin' }), // 非对象
            JSON.stringify({ navCardPosition: null }),
        ]

        for (const raw of malformed) {
            medium.writeString('view-state', raw)
            expect(loadNavCardPosition()).toBeNull()
        }
    })
})
