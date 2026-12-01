/**
 * previewMoveNode 的单元测试：位置更新、碰撞判定与入参隔离。
 */

import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import * as medium from '@/persistence/medium/indexed_db'
import { previewMoveNode } from './preview_move_node'

import type { GraphData, NodeId } from '@my-project/graph-engine'

describe('previewMoveNode', () => {
    let golden: GraphData

    beforeEach(async () => {
        await medium.resetMediumForTests()
        golden = await createGoldenTestGraphV2()
    })

    test('移动到空位：collides false，previewGraph 中目标节点位置已更新，其他节点不变', async () => {
        const result = previewMoveNode(golden, 'node-g1' as NodeId, {
            x: 1000,
            y: 400,
        })

        expect(result.collides).toBe(false)
        expect(result.previewGraph.nodes.find((node) => node.id === 'node-g1')?.position).toEqual({ x: 1000, y: 400 })
        expect(result.previewGraph.nodes.find((node) => node.id === 'node-g2')?.position).toEqual({ x: 350, y: 200 })
        expect(result.previewGraph.nodes.find((node) => node.id === 'node-g3')?.position).toEqual({ x: 650, y: 200 })
    })

    test('移动到 node-g2 所在位置 (350,200) → collides true', async () => {
        const result = previewMoveNode(golden, 'node-g1' as NodeId, {
            x: 350,
            y: 200,
        })

        expect(result.collides).toBe(true)
        // 碰撞不阻止移动模拟——预览图仍生成新位置
        expect(result.previewGraph.nodes.find((node) => node.id === 'node-g1')?.position).toEqual({ x: 350, y: 200 })
    })

    test('不修改入参 graph', async () => {
        const result = previewMoveNode(golden, 'node-g1' as NodeId, {
            x: 1000,
            y: 400,
        })

        expect(golden.nodes.find((node) => node.id === 'node-g1')?.position).toEqual({ x: 50, y: 200 })
        expect(result.previewGraph).not.toBe(golden)
    })
})
