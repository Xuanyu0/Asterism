/**
 * move 预览尺寸声明测试：通过真实 declare_styles 断言边宽随预览、回弹与提交更新。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { NODE_GLIDE_DURATION_MS } from '@/feature-tools/capabilities/visual-effect/motion_playback'
import { buildGraphDataSizeStyles } from '@/cytoscape/utils/mapper-utils/size_styles'
import { createMoveNodeTool } from './move_node'

import type { GraphData } from '@my-project/graph-engine'
import type { Hit, Point, EventRuntimeData } from '@/input/types'

const { mockSyncFromGraphData, mockDeclareStyles, mockGetNodePosition } = vi.hoisted(() => {
    const nodePositionsMap = new Map<string, { x: number; y: number }>()

    const mockSyncFromGraphData = vi.fn(
        (graph: { nodes: Array<{ id: string; position?: { x: number; y: number } }> }) => {
            nodePositionsMap.clear()
            for (const node of graph.nodes) {
                if (node.position) {
                    nodePositionsMap.set(node.id, { x: node.position.x, y: node.position.y })
                }
            }
        },
    )
    const mockGetNodePosition = vi.fn((nodeId: string): { x: number; y: number } | null => {
        return nodePositionsMap.get(nodeId) ?? null
    })

    return {
        mockSyncFromGraphData,
        mockDeclareStyles: vi.fn(),
        mockGetNodePosition,
    }
})

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({
        syncFromGraphData: mockSyncFromGraphData,
        getNodePosition: mockGetNodePosition,
        declareStyles: mockDeclareStyles,
    }),
}))

const raf = vi.hoisted(() => {
    let nextId = 1
    const pending = new Map<number, FrameRequestCallback>()

    return {
        request(callback: FrameRequestCallback): number {
            const id = nextId++
            pending.set(id, callback)
            return id
        },
        cancel(id: number): void {
            pending.delete(id)
        },
        flush(now: number): void {
            const callbacks = [...pending.values()]
            pending.clear()
            for (const callback of callbacks) callback(now)
        },
        reset(): void {
            pending.clear()
            nextId = 1
        },
    }
})

function runGlide(base = 1000): void {
    raf.flush(base)
    raf.flush(base + NODE_GLIDE_DURATION_MS / 2)
    raf.flush(base + NODE_GLIDE_DURATION_MS)
}

function observe(hit: Hit, position: Point): EventRuntimeData {
    return {
        pointer: {
            renderedPosition: position,
            modelPosition: position,
            hit,
            wheelDelta: 0,
        },
        key: { key: '', modifiers: '' },
    }
}

function pickNode(handler: ReturnType<typeof createMoveNodeTool>, nodeId: string, position: Point): void {
    handler.pickAtPointer(observe({ kind: 'node', id: nodeId }, position))
}

function move(handler: ReturnType<typeof createMoveNodeTool>, position: Point): void {
    handler.followPicked(observe({ kind: 'unknown' }, position))
    // 跟随预览按 rAF 帧合并：测试里按“下一帧”刷新
    raf.flush(0)
}

async function place(handler: ReturnType<typeof createMoveNodeTool>, position: Point): Promise<void> {
    await handler.placeAttempt(observe({ kind: 'unknown' }, position))
}

type Declaration = [string, Map<string, Readonly<Record<string, number | string>>>, unknown]

function moveSizeDeclarations(): Declaration[] {
    return mockDeclareStyles.mock.calls.filter(([owner]) => owner === 'move-size') as Declaration[]
}

function committedEdgeWidth(graph: GraphData): number {
    return buildGraphDataSizeStyles(graph).get('edge-g12')!.width!
}

beforeEach(async () => {
    resetGraphStoreForTests()
    await medium.resetMediumForTests()
    const golden = await createGoldenTestGraphV2()
    await commitGraphs({ upserts: [golden], deletes: [] })
    await useLifecycle().registerAllGraphs()
    await useGraphStore().loadGraphToView(golden.id)

    vi.clearAllMocks()
    mockSyncFromGraphData(golden)

    raf.reset()
    vi.stubGlobal('requestAnimationFrame', raf.request)
    vi.stubGlobal('cancelAnimationFrame', raf.cancel)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('move 预览尺寸与边宽', () => {
    test('拖动预览：按预览图更新边宽（区别于已提交图）', () => {
        const handler = createMoveNodeTool()
        handler.activate()

        pickNode(handler, 'node-g1', { x: 50, y: 200 })
        runGlide()
        move(handler, { x: 2000, y: 2000 })

        const previewGraph = vi.mocked(mockSyncFromGraphData).mock.calls.at(-1)![0] as GraphData
        const lastCall = moveSizeDeclarations().at(-1)!
        const targets = lastCall[1]

        expect(lastCall[2]).toBeUndefined()
        expect(targets).toEqual(buildGraphDataSizeStyles(previewGraph))
        expect(targets.get('edge-g12')!.width).not.toBe(committedEdgeWidth(useGraphStore().graphView!))
    })

    test('取消回弹：末帧声明已提交边宽，结束后撤销预览尺寸', () => {
        const handler = createMoveNodeTool()
        handler.activate()

        pickNode(handler, 'node-g1', { x: 350, y: 200 })
        runGlide()
        return place(handler, { x: 350, y: 200 }).then(() => {
            expect(handler.notification).not.toBeNull()

            const committedWidth = committedEdgeWidth(useGraphStore().graphView!)
            mockDeclareStyles.mockClear()

            handler.notification!.onCancel()
            runGlide(2000)

            const declarations = moveSizeDeclarations()
            const lastCall = declarations.at(-1)!
            expect(lastCall[1].size).toBe(0)

            const lastNonEmpty = declarations.filter(([, targets]) => targets.size > 0).at(-1)!
            expect(lastNonEmpty[1].get('edge-g12')!.width).toBe(committedWidth)
        })
    })

    test('提交：最终预览边宽与已提交图一致，随后撤销预览尺寸', async () => {
        const handler = createMoveNodeTool()
        handler.activate()

        pickNode(handler, 'node-g1', { x: 50, y: 200 })
        runGlide()
        move(handler, { x: 600, y: 350 })
        await place(handler, { x: 2000, y: 2000 })

        const declarations = moveSizeDeclarations()
        expect(declarations.at(-1)![1].size).toBe(0)

        const lastNonEmpty = declarations.filter(([, targets]) => targets.size > 0).at(-1)!
        expect(lastNonEmpty[1].get('edge-g12')!.width).toBe(committedEdgeWidth(useGraphStore().graphView!))
    })
})
