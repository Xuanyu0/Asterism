/**
 * 移动节点工具（createMoveNodeTool）的命令与行为测试。
 *
 * @remarks
 * 1. 绑定表已归入族级 config，工具只暴露命令；测试直接构造观测传给命令。
 * 2. syncFromGraphData mock 将图节点位置写回 nodePositionsMap，getNodePosition mock 从该表读取。
 * 3. `subTool()` 由拾取状态派生，故每次交互前都重新判定当前子工具。
 * 4. 渲染坐标与模型坐标同值（换算按恒等处理）；未给位置的单击沿用上一次的位置。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { NODE_GLIDE_DURATION_MS } from '@/feature-tools/capabilities/visual-effect/motion_playback'
import { createMoveNodeTool } from './move_node'
import { useRenderer } from '@/cytoscape/useRenderer'

import type { Hit, Point, EventRuntimeData } from '@/input/types'

const {
    nodePositionsMap,
    mockDeclarePickedStyle,
    mockDeclareWarningStyle,
    mockDeclareGraphSizeTransition,
    mockClearGraphSizeTransition,
} = vi.hoisted(() => {
    const nodePositionsMap = new Map<string, { x: number; y: number }>()

    nodePositionsMap.set('node-g1', { x: 50, y: 200 })
    nodePositionsMap.set('node-g2', { x: 350, y: 200 })
    nodePositionsMap.set('node-g3', { x: 650, y: 200 })
    nodePositionsMap.set('node-g4', { x: 950, y: 200 })
    nodePositionsMap.set('node-g5', { x: 50, y: 500 })
    nodePositionsMap.set('node-g6', { x: 350, y: 500 })

    return {
        nodePositionsMap,
        mockDeclarePickedStyle: vi.fn(),
        mockDeclareWarningStyle: vi.fn(),
        mockDeclareGraphSizeTransition: vi.fn(),
        mockClearGraphSizeTransition: vi.fn(),
    }
})

// Cytoscape 需要 Canvas API，jsdom 不支持。唯一需要 mock 的边界。
vi.mock('@/cytoscape/useRenderer', () => {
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
        useRenderer: () => ({
            syncFromGraphData: mockSyncFromGraphData,
            getNodePosition: mockGetNodePosition,
        }),
    }
})

// 工具测试只关心语义声明：拾取与警示交给效果层，属性值不在本层断言。
vi.mock('@/feature-tools/capabilities/visual-effect/declare_styles', () => ({
    declarePickedStyle: mockDeclarePickedStyle,
    declareWarningStyle: mockDeclareWarningStyle,
    declareGraphSizeTransition: mockDeclareGraphSizeTransition,
    clearGraphSizeTransition: mockClearGraphSizeTransition,
}))

/** 最近一次观测的位置；未给位置的单击沿用它，模拟"就在此刻的位置按下"。 */
let currentPosition: Point = { x: 0, y: 0 }

/**
 * 可驱动的 rAF 替身：补间断言靠手动排帧，不依赖真实时间。
 *
 * @remarks
 * `flush(now)` 执行当前排队的全部回调并把时间戳显式交给补间，
 * 因此测试可以按任意节奏检查首帧 / 中间帧 / 末帧。
 */
const raf = vi.hoisted(() => {
    let nextId = 1
    const pending = new Map<number, FrameRequestCallback>()

    return {
        pending,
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

/** 跑完一次拾取/回弹补间：首帧、半程、末帧。步长取自补间常量，改时长不会失效。 */
function runGlide(base = 1000): void {
    raf.flush(base)
    raf.flush(base + NODE_GLIDE_DURATION_MS / 2)
    raf.flush(base + NODE_GLIDE_DURATION_MS)
}

/** 由命中与位置构造观测；渲染坐标与模型坐标同值。 */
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

/** 按当前子工具与形态调对应命令；观测直接构造，不再铺垫输入状态。 */
function fire(
    handler: ReturnType<typeof createMoveNodeTool>,
    form: 'click' | 'move',
    probe: { hit: Hit; position?: Point },
): void | Promise<void> {
    const position = probe.position ?? currentPosition
    currentPosition = position
    const data = observe(probe.hit, position)
    const picked = handler.subTool() === 'picked'
    if (form === 'move') {
        if (picked) return handler.followPicked(data)
        return
    }
    return picked ? handler.placeAttempt(data) : handler.pickAtPointer(data)
}

function clickNode(handler: ReturnType<typeof createMoveNodeTool>, nodeId: string): void | Promise<void> {
    return fire(handler, 'click', { hit: { kind: 'node', id: nodeId } })
}

/** 已拾取态的放置点击：命中任意都触发。 */
function clickAny(handler: ReturnType<typeof createMoveNodeTool>, position: Point): void | Promise<void> {
    return fire(handler, 'click', { hit: { kind: 'unknown' }, position })
}

function move(handler: ReturnType<typeof createMoveNodeTool>, position: Point): void {
    fire(handler, 'move', { hit: { kind: 'unknown' }, position })
    // 跟随预览按 rAF 帧合并：测试里按“下一帧”刷新，与浏览器行为一致
    raf.flush(0)
}

function resetNodePositionsToGolden(): void {
    nodePositionsMap.clear()
    nodePositionsMap.set('node-g1', { x: 50, y: 200 })
    nodePositionsMap.set('node-g2', { x: 350, y: 200 })
    nodePositionsMap.set('node-g3', { x: 650, y: 200 })
    nodePositionsMap.set('node-g4', { x: 950, y: 200 })
    nodePositionsMap.set('node-g5', { x: 50, y: 500 })
    nodePositionsMap.set('node-g6', { x: 350, y: 500 })
}

beforeEach(async () => {
    resetGraphStoreForTests()
    await medium.resetMediumForTests()
    const golden = await createGoldenTestGraphV2()
    await commitGraphs({ upserts: [golden], deletes: [] })
    // loadGraphToView 不再负责注册——先全量注册所有持久化图
    await useLifecycle().registerAllGraphs()
    const store = useGraphStore()
    await store.loadGraphToView(golden.id)

    currentPosition = { x: 0, y: 0 }
    vi.clearAllMocks()
    resetNodePositionsToGolden()

    raf.reset()
    vi.stubGlobal('requestAnimationFrame', raf.request)
    vi.stubGlobal('cancelAnimationFrame', raf.cancel)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('createMoveNodeTool 子工具', () => {
    test('subTool() 由拾取状态派生：拾取后变为 picked', async () => {
        const handler = createMoveNodeTool()
        handler.activate()

        await clickNode(handler, 'node-g1')
        expect(handler.subTool()).toBe('picked')
    })
})

describe('activate / deactivate 生命周期', () => {
    let handler: ReturnType<typeof createMoveNodeTool>

    beforeEach(() => {
        handler = createMoveNodeTool()
        handler.activate()
    })

    test('激活后 isActive 为 true 且 cursorClass 为 cursor-grab', () => {
        expect(handler.isActive).toBe(true)
        expect(handler.cursorClass).toBe('cursor-grab')
    })

    test('激活后 notification 为 null', () => {
        expect(handler.notification).toBeNull()
    })

    test('deactivate 后 isActive 为 false 且 cursorClass 为 null', () => {
        handler.deactivate()
        expect(handler.isActive).toBe(false)
        expect(handler.cursorClass).toBeNull()
    })

    test('deactivate 重置后再次 activate 状态正确', () => {
        handler.deactivate()
        expect(handler.isActive).toBe(false)

        handler.activate()
        expect(handler.isActive).toBe(true)
        expect(handler.cursorClass).toBe('cursor-grab')
    })

    test('deactivate 后再次 activate 与新建实例一致：拾取态清空', async () => {
        await clickNode(handler, 'node-g1')
        expect(handler.subTool()).toBe('picked')

        handler.deactivate()
        handler.activate()
        const fresh = createMoveNodeTool()
        fresh.activate()

        expect(handler.subTool()).toBe(fresh.subTool())
        expect(handler.cursorClass).toBe(fresh.cursorClass)
        expect(handler.notification).toBeNull()
    })
})

describe('idle → picked 状态转换', () => {
    let handler: ReturnType<typeof createMoveNodeTool>

    beforeEach(() => {
        handler = createMoveNodeTool()
        handler.activate()
    })

    test('单击节点拾取后声明拾取样式', async () => {
        await clickNode(handler, 'node-g1')

        expect(mockDeclarePickedStyle).toHaveBeenCalledWith('move', ['node-g1'], 'node')
    })

    test('拾取补间：从原位滑向指针，末帧落在 (300,400)', async () => {
        const renderer = useRenderer()

        move(handler, { x: 300, y: 400 })
        await clickNode(handler, 'node-g1')
        runGlide()

        const syncMock = vi.mocked(renderer.syncFromGraphData)
        const positions = syncMock.mock.calls.map(
            ([graph]) => graph.nodes.find((node: { id: string }) => node.id === 'node-g1')!.position,
        )

        // 首帧仍在原位、末帧精确落位，中间帧位于两者之间——不是瞬移
        expect(positions.at(0)).toEqual({ x: 50, y: 200 })
        expect(positions.at(-1)).toEqual({ x: 300, y: 400 })
        expect(positions.some((position) => position!.x > 50 && position!.x < 300)).toBe(true)
        expect(mockDeclarePickedStyle).toHaveBeenCalledWith('move', ['node-g1'], 'node')
    })

    test('拾取后移动：补间结束后直接跟随指针，拾取声明保持', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')
        runGlide()

        move(handler, { x: 500, y: 300 })
        move(handler, { x: 600, y: 350 })

        const syncMock = vi.mocked(renderer.syncFromGraphData)
        const lastGraph = syncMock.mock.calls.at(-1)![0]
        const moved = lastGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(moved.position).toEqual({ x: 600, y: 350 })
        expect(mockDeclarePickedStyle).toHaveBeenCalledWith('move', ['node-g1'], 'node')
    })

    test('同一帧内多次移动合并为一次预览刷新，以最后位置为准', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')
        runGlide()
        vi.mocked(renderer.syncFromGraphData).mockClear()

        fire(handler, 'move', { hit: { kind: 'unknown' }, position: { x: 500, y: 300 } })
        fire(handler, 'move', { hit: { kind: 'unknown' }, position: { x: 600, y: 350 } })
        expect(renderer.syncFromGraphData).not.toHaveBeenCalled()

        raf.flush(0)

        expect(renderer.syncFromGraphData).toHaveBeenCalledTimes(1)
        const lastGraph = vi.mocked(renderer.syncFromGraphData).mock.calls[0]![0]
        const moved = lastGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(moved.position).toEqual({ x: 600, y: 350 })
    })

    test('移动到碰撞位置 → 警示声明含该节点', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')
        runGlide()

        move(handler, { x: 350, y: 200 })

        const lastGraph = vi.mocked(renderer.syncFromGraphData).mock.calls.at(-1)![0]
        const moved = lastGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(moved.position).toEqual({ x: 350, y: 200 })
        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('move-collision', ['node-g1'], 'node', {
            motion: false,
        })
    })

    test('移动到空位 → 警示声明为空', async () => {
        await clickNode(handler, 'node-g1')
        runGlide()

        move(handler, { x: 1000, y: 400 })

        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('move-collision', [], 'node', { motion: false })
    })

    test('碰撞后移动到不碰撞位置 → 警示最后一次声明为空', async () => {
        await clickNode(handler, 'node-g1')
        runGlide()

        move(handler, { x: 350, y: 200 })
        move(handler, { x: 1000, y: 400 })

        const warningDeclarations = mockDeclareWarningStyle.mock.calls.filter(([owner]) => owner === 'move-collision')

        expect(warningDeclarations.at(-1)![1]).toEqual([])
    })

    test('idle 时移动 → syncFromGraphData 不被调用', () => {
        const renderer = useRenderer()

        move(handler, { x: 300, y: 400 })
        move(handler, { x: 350, y: 350 })

        expect(renderer.syncFromGraphData).not.toHaveBeenCalled()
    })

    test('拖动预览先以 move-size 声明预览图尺寸（无动效），再 sync 投影', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')
        runGlide()

        mockDeclareGraphSizeTransition.mockClear()
        vi.mocked(renderer.syncFromGraphData).mockClear()

        move(handler, { x: 600, y: 350 })

        const sizeCall = mockDeclareGraphSizeTransition.mock.calls.at(-1)!
        expect(sizeCall[0]).toBe('move-size')
        expect(sizeCall[1].nodes.find((node: { id: string }) => node.id === 'node-g1').position).toEqual({
            x: 600,
            y: 350,
        })
        expect(sizeCall[2]).toEqual({ motion: false })

        const sizeOrder = mockDeclareGraphSizeTransition.mock.invocationCallOrder.at(-1)!
        const syncOrder = vi.mocked(renderer.syncFromGraphData).mock.invocationCallOrder.at(-1)!
        expect(sizeOrder).toBeLessThan(syncOrder)
    })
})

describe('picked → idle 无碰撞放置', () => {
    let handler: ReturnType<typeof createMoveNodeTool>

    beforeEach(async () => {
        handler = createMoveNodeTool()
        handler.activate()

        move(handler, { x: 2000, y: 2000 })
        await clickNode(handler, 'node-g1')
        runGlide()
    })

    test('无碰撞放置后节点位置写入 GraphData', async () => {
        const store = useGraphStore()
        const nodeBefore = store.graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(nodeBefore.position).toEqual({ x: 50, y: 200 })

        await clickAny(handler, { x: 2000, y: 2000 })

        const nodeAfter = store.graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(nodeAfter.position).toEqual({ x: 2000, y: 2000 })
    })

    test('无碰撞放置后声明拾取清除态与空警示', async () => {
        await clickAny(handler, { x: 2000, y: 2000 })

        expect(mockDeclarePickedStyle).toHaveBeenCalledWith('move', ['node-g1'], 'node-clear')
        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('move-collision', [], 'node', { motion: false })
    })

    test('无碰撞放置后工具仍激活、光标回到 crosshair、通知为空', async () => {
        await clickAny(handler, { x: 2000, y: 2000 })

        expect(handler.isActive).toBe(true)
        expect(handler.cursorClass).toBe('cursor-grab')
        expect(handler.notification).toBeNull()
    })

    test('拾取后无中间 pointermove 直接按压：提交到按压坐标', async () => {
        const store = useGraphStore()
        const fresh = createMoveNodeTool()
        fresh.activate()

        await fire(fresh, 'click', { hit: { kind: 'node', id: 'node-g1' }, position: { x: 50, y: 200 } })
        expect(fresh.subTool()).toBe('picked')

        await fire(fresh, 'click', { hit: { kind: 'unknown' }, position: { x: 1200, y: 800 } })

        const nodeAfter = store.graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(nodeAfter.position).toEqual({ x: 1200, y: 800 })
    })

    test('预览位置与按压位置不同时：提交到按压坐标而非预览位置', async () => {
        const store = useGraphStore()

        move(handler, { x: 600, y: 350 })
        expect(store.graphView!.nodes.find((n) => n.id === 'node-g1')!.position).toEqual({ x: 50, y: 200 })

        await clickAny(handler, { x: 1800, y: 900 })

        const nodeAfter = store.graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(nodeAfter.position).toEqual({ x: 1800, y: 900 })
    })

    test('提交成功后撤销 move-size 预览尺寸声明', async () => {
        mockClearGraphSizeTransition.mockClear()

        await clickAny(handler, { x: 2000, y: 2000 })

        expect(mockClearGraphSizeTransition).toHaveBeenCalledWith('move-size')
    })
})

describe('cancelPick（弹回）', () => {
    let handler: ReturnType<typeof createMoveNodeTool>

    beforeEach(async () => {
        handler = createMoveNodeTool()
        handler.activate()

        move(handler, { x: 350, y: 200 })
        await clickNode(handler, 'node-g1')
        runGlide()
        // 触发放置尝试 → 引擎检测到碰撞 → notification 非 null
        await clickAny(handler, { x: 350, y: 200 })
    })

    test('碰撞后 notification 非 null（前置条件验证）', () => {
        expect(handler.notification).not.toBeNull()
        expect(handler.notification!.visible).toBe(true)
        expect(handler.notification!.message).toContain('碰撞')
    })

    test('cancelPick 用补间弹回，结束后同步真实图且 node-g1 恢复 (50,200)', () => {
        const renderer = useRenderer()
        handler.notification!.onCancel()
        runGlide(2000)

        const calls = vi.mocked(renderer.syncFromGraphData).mock.calls
        const positions = calls.map(
            ([graph]) => graph.nodes.find((node: { id: string }) => node.id === 'node-g1')!.position,
        )

        // 回弹途中先经过中间位置，末次同步落在真实位置
        expect(positions.some((position) => position!.x > 50 && position!.x < 350)).toBe(true)
        expect(positions.at(-1)).toEqual({ x: 50, y: 200 })
    })

    test('cancelPick 把拾取声明切到清除态并回到 crosshair', () => {
        handler.notification!.onCancel()

        expect(mockDeclarePickedStyle).toHaveBeenCalledWith('move', ['node-g1'], 'node-clear')
        expect(mockDeclareWarningStyle).toHaveBeenCalledWith('move-collision', [], 'node', { motion: false })
        expect(handler.cursorClass).toBe('cursor-grab')
        expect(handler.notification).toBeNull()
    })

    test('cancelPick 回弹帧持续声明预览尺寸，结束后撤销 move-size 露出已提交尺寸', () => {
        mockDeclareGraphSizeTransition.mockClear()
        mockClearGraphSizeTransition.mockClear()

        handler.notification!.onCancel()
        runGlide(2000)

        const lastSizeGraph = mockDeclareGraphSizeTransition.mock.calls.at(-1)![1]
        expect(lastSizeGraph.nodes.find((node: { id: string }) => node.id === 'node-g1').position).toEqual({
            x: 50,
            y: 200,
        })
        expect(mockClearGraphSizeTransition).toHaveBeenCalledWith('move-size')
        expect(mockClearGraphSizeTransition.mock.invocationCallOrder.at(-1)!).toBeGreaterThan(
            mockDeclareGraphSizeTransition.mock.invocationCallOrder.at(-1)!,
        )
    })

    test('deactivate 在 picked 状态时收敛到真实图', () => {
        const renderer = useRenderer()
        handler.deactivate()

        expect(mockDeclarePickedStyle).toHaveBeenLastCalledWith('move', [], 'node')
        expect(mockDeclareWarningStyle).toHaveBeenLastCalledWith('move-collision', [], 'node', { motion: false })
        expect(mockClearGraphSizeTransition).toHaveBeenCalledWith('move-size')

        const calls = vi.mocked(renderer.syncFromGraphData).mock.calls
        const lastGraph = calls.at(-1)![0]
        const g1 = lastGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(g1.position).toEqual({ x: 50, y: 200 })
    })

    test('deactivate 丢弃未完成的回弹补间：不再产生帧', () => {
        const renderer = useRenderer()
        handler.notification!.onCancel()

        handler.deactivate()
        const countAfterDeactivate = vi.mocked(renderer.syncFromGraphData).mock.calls.length

        runGlide(3000)
        expect(vi.mocked(renderer.syncFromGraphData).mock.calls.length).toBe(countAfterDeactivate)
    })
})

describe('cursorClass / notification 计算属性', () => {
    test('未激活时 cursorClass 与 notification 都为 null', () => {
        const handler = createMoveNodeTool()
        expect(handler.cursorClass).toBeNull()
        expect(handler.notification).toBeNull()
    })

    test('激活且未拾取时 cursorClass 为 cursor-grab、notification 为 null', () => {
        const handler = createMoveNodeTool()
        handler.activate()
        expect(handler.cursorClass).toBe('cursor-grab')
        expect(handler.notification).toBeNull()
    })
})
