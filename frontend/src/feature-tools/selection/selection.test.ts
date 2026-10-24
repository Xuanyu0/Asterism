/**
 * 选中集（`createSelection`）核心规则的单元测试：flip / union、节点优先级归一、陈旧边保留、clear。
 *
 * @remarks
 * 端点归一读取当前视图的边，测试以 `vi.mock` 提供一个固定的 `graphView`。
 */

import { createSelection } from './selection'

const { edges } = vi.hoisted(() => ({
    edges: [
        { id: 'edge-ab', source: 'a', target: 'b' },
        { id: 'edge-bc', source: 'b', target: 'c' },
    ],
}))

vi.mock('@/graph/graph_store', () => ({
    useGraphStore: () => ({ graphView: { id: 'graph-under-test', edges } }),
}))

test('applyBox flip：框内已选中的节点被翻转取消，未选中的被选中', () => {
    const selection = createSelection()
    selection.toggleNode('a')

    selection.applyBox(['a', 'b'], 'flip')

    expect(selection.nodeIds.has('a')).toBe(false)
    expect(selection.nodeIds.has('b')).toBe(true)
})

test('applyBox union：既有选中保留，框内节点并入', () => {
    const selection = createSelection()
    selection.toggleNode('a')

    selection.applyBox(['b'], 'union')

    expect([...selection.nodeIds].sort()).toEqual(['a', 'b'])
})

test('节点优先级归一：选中边后再选中其端点，该边从选中集消失', () => {
    const selection = createSelection()
    selection.toggleEdge('edge-ab')

    selection.toggleNode('a')

    expect(selection.nodeIds.has('a')).toBe(true)
    expect(selection.edgeIds.has('edge-ab')).toBe(false)
})

test('节点优先级归一：取消端点选中后该边不自动恢复', () => {
    const selection = createSelection()
    selection.toggleEdge('edge-ab')
    selection.toggleNode('a')

    selection.toggleNode('a')

    expect(selection.nodeIds.has('a')).toBe(false)
    expect(selection.edgeIds.size).toBe(0)
})

test('端点查不到（边不在当前图）时边保留在选中集', () => {
    const selection = createSelection()
    selection.toggleNode('a')

    selection.toggleEdge('edge-gone')

    expect(selection.edgeIds.has('edge-gone')).toBe(true)
})

test('clear 后视图为空', () => {
    const selection = createSelection()
    selection.toggleNode('a')
    selection.toggleEdge('edge-bc')
    expect(selection.isEmpty).toBe(false)

    selection.clear()

    expect(selection.isEmpty).toBe(true)
    expect(selection.elementIds).toEqual([])
})
