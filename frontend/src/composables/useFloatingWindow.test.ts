/**
 * useFloatingWindow.test.ts
 *
 * 功能：
 *     浮空窗状态单例（useFloatingWindow）的单元测试。
 *     覆盖单例性、open/close 状态流转、clearValidationResult 联动。
 *
 * 规则：
 *     1. 单例在文件级共享（模块级单例），各测试通过 close 复位。
 *     2. graphStore 使用真实单例，clearValidationResult 经操作用例层 spy 断言。
 */

import { resetGraphStoreForTests } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useFloatingWindow } from './useFloatingWindow'

import type { NodeData } from '@my-project/graph-engine'

const fixtureNode: NodeData = {
    id: 'node-1',
    graphId: 'graph-1',
    role: 'knowledge',
    kind: 'real',
    label: '测试节点',
    degree: 0,
}

describe('useFloatingWindow', () => {
    let floatingWindow: ReturnType<typeof useFloatingWindow>

    beforeEach(() => {
        resetGraphStoreForTests()
        floatingWindow = useFloatingWindow()
        floatingWindow.close()
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    test('模块级单例：多次调用返回同一实例', () => {
        const another = useFloatingWindow()
        expect(another).toBe(floatingWindow)
    })

    test('open 写入展示数据，close 置空', () => {
        floatingWindow.open(fixtureNode)
        // ref 包裹的对象是 reactive proxy，用 toEqual 断言内容一致
        expect(floatingWindow.floatingData.value).toEqual(fixtureNode)

        floatingWindow.close()
        expect(floatingWindow.floatingData.value).toBeNull()
    })

    test('close 触发 clearValidationResult 联动', () => {
        const operations = useGraphOperation()
        const spy = vi.spyOn(operations, 'clearValidationResult')

        floatingWindow.open(fixtureNode)
        floatingWindow.close()

        expect(spy).toHaveBeenCalledTimes(1)
        expect(floatingWindow.floatingData.value).toBeNull()
    })
})
