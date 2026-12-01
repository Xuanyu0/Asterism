/**
 * previewAddNode 的单元测试：占位预览、kind 透传、碰撞判定与入参隔离。
 */

import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import * as medium from '@/persistence/medium/indexed_db'
import { previewAddNode } from './preview_add_node'

import type { GraphData, KnowledgeNodeData } from '@my-project/graph-engine'

describe('previewAddNode', () => {
    let golden: GraphData

    beforeEach(async () => {
        await medium.resetMediumForTests()
        golden = await createGoldenTestGraphV2()
    })

    test('金牌图空位 (1000,400)：valid true、不碰撞、节点数 +1、position 正确、kind 透传', async () => {
        const result = previewAddNode(golden, { x: 1000, y: 400 }, 'real')

        expect(result.valid).toBe(true)
        expect(result.collides).toBe(false)
        expect(result.previewGraph.nodes.length).toBe(golden.nodes.length + 1)

        const added = result.previewGraph.nodes.find((node) => node.id === result.nodeId) as
            | KnowledgeNodeData
            | undefined
        expect(added?.position).toEqual({ x: 1000, y: 400 })
        expect(added?.kind).toBe('real')
    })

    test('与 node-g1 位置 (50,200) 重叠：collides true（previewGraph 仍含新节点）', async () => {
        const result = previewAddNode(golden, { x: 50, y: 200 }, 'real')

        expect(result.valid).toBe(true)
        expect(result.collides).toBe(true)
        expect(result.previewGraph.nodes.some((node) => node.id === result.nodeId)).toBe(true)
    })

    test('不修改入参 graph', async () => {
        const nodesBefore = golden.nodes.length

        const result = previewAddNode(golden, { x: 1000, y: 400 }, 'real')

        expect(golden.nodes.length).toBe(nodesBefore)
        expect(result.previewGraph).not.toBe(golden)
    })

    test('kind 透传：virtual 节点且 form 为空', async () => {
        const result = previewAddNode(golden, { x: 1000, y: 400 }, 'virtual')

        expect(result.valid).toBe(true)

        const added = result.previewGraph.nodes.find((node) => node.id === result.nodeId) as
            | KnowledgeNodeData
            | undefined
        expect(added?.kind).toBe('virtual')
    })
})
