/**
 * 移动节点工具（createMoveNodeTool）的命令与行为测试。
 *
 * @remarks
 * 1. 绑定表已归入族级 config，工具只暴露命令；测试按当前子工具直接调命令。
 * 2. syncFromGraphData mock 将图节点位置写回 nodePositionsMap，getNodePosition mock 从该表读取。
 * 3. `subTool()` 由拾取状态派生，故每次交互前都重新判定当前子工具。
 */

import { useGraphStore, resetGraphStoreForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { createMoveNodeTool } from './move_node'
import { useRenderer } from '@/cytoscape/useRenderer'
import { useInputState } from '@/input/input_state'

import type { Hit, InputEvent, Point } from '@/input/types'

const { nodePositionsMap, mockToModelPosition } = vi.hoisted(() => {
    const nodePositionsMap = new Map<string, { x: number; y: number }>()
    const mockToModelPosition = vi.fn((position: { x: number; y: number }) => position)

    nodePositionsMap.set('node-g1', { x: 50, y: 200 })
    nodePositionsMap.set('node-g2', { x: 350, y: 200 })
    nodePositionsMap.set('node-g3', { x: 650, y: 200 })
    nodePositionsMap.set('node-g4', { x: 950, y: 200 })
    nodePositionsMap.set('node-g5', { x: 50, y: 500 })
    nodePositionsMap.set('node-g6', { x: 350, y: 500 })

    return { nodePositionsMap, mockToModelPosition }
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
    const mockSetOwnerClasses = vi.fn()
    const mockClearAllPreviews = vi.fn()

    return {
        useRenderer: () => ({
            syncFromGraphData: mockSyncFromGraphData,
            getNodePosition: mockGetNodePosition,
            setOwnerClasses: mockSetOwnerClasses,
            clearAllPreviews: mockClearAllPreviews,
            toModelPosition: mockToModelPosition,
        }),
    }
})

/** 按当前子工具与事件形态调对应命令；同时把命中与位置写进输入状态。 */
function fire(
    handler: ReturnType<typeof createMoveNodeTool>,
    event: InputEvent,
    probe: { hit: Hit; targetId?: string; position?: Point },
): void | Promise<void> {
    // 未给位置时沿用当前指针位置：点击表示“就在此刻的位置按下”，不应把位置清零
    const position = probe.position ?? useInputState().pointerState().position
    useInputState().setPointerState(position, { hit: probe.hit, targetId: probe.targetId })
    const picked = handler.subTool() === 'picked'
    if (event.form === 'move') {
        if (picked) return handler.followPicked()
        return
    }
    return picked ? handler.placeAttempt() : handler.pickAtPointer()
}

function clickNode(handler: ReturnType<typeof createMoveNodeTool>, nodeId: string): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', key: 'left', form: 'click', hit: 'node', modifiers: '' },
        { hit: 'node', targetId: nodeId },
    )
}

/** 已拾取态的放置点击：命中任意都触发。 */
function clickAny(handler: ReturnType<typeof createMoveNodeTool>, position: Point): void | Promise<void> {
    return fire(
        handler,
        { device: 'pointer', key: 'left', form: 'click', hit: 'none', modifiers: '' },
        { hit: 'none', position },
    )
}

function move(handler: ReturnType<typeof createMoveNodeTool>, position: Point): void | Promise<void> {
    return fire(handler, { device: 'pointer', form: 'move', modifiers: '' }, { hit: 'none', position })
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

    useInputState().clearModifiers()
    useInputState().resetHit()
    vi.clearAllMocks()
    mockToModelPosition.mockImplementation((position) => position)
    resetNodePositionsToGolden()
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

    test('激活后 isActive 为 true 且 cursorClass 为 cursor-crosshair', () => {
        expect(handler.isActive).toBe(true)
        expect(handler.cursorClass).toBe('cursor-crosshair')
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
        expect(handler.cursorClass).toBe('cursor-crosshair')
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

    test('单击节点拾取后声明 move-picked 集合', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')

        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', ['node-g1'], 'move-picked')
    })

    test('拾取吸附：syncFromGraphData 收到含 node-g1 @ (300,400) 的预览图', async () => {
        const renderer = useRenderer()

        move(handler, { x: 300, y: 400 })
        await clickNode(handler, 'node-g1')

        const syncMock = vi.mocked(renderer.syncFromGraphData)
        expect(syncMock).toHaveBeenCalledTimes(1)
        const previewGraph = syncMock.mock.calls[0]![0]
        const moved = previewGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(moved.position).toEqual({ x: 300, y: 400 })
        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', ['node-g1'], 'move-picked')
    })

    test('拾取后移动：syncFromGraphData 被调用且 move-picked 保持', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')

        move(handler, { x: 500, y: 300 })
        move(handler, { x: 600, y: 350 })

        const syncMock = vi.mocked(renderer.syncFromGraphData)
        // 拾取当刻吸附一次，随后两次移动各刷新一次
        expect(syncMock).toHaveBeenCalledTimes(3)
        const lastGraph = syncMock.mock.calls.at(-1)![0]
        const moved = lastGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(moved.position).toEqual({ x: 600, y: 350 })
        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', ['node-g1'], 'move-picked')
    })

    test('移动到碰撞位置 → preview-collision 集合含该节点', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')

        move(handler, { x: 350, y: 200 })

        // 拾取当刻吸附一次，移动后再刷新一次
        expect(renderer.syncFromGraphData).toHaveBeenCalledTimes(2)
        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', ['node-g1'], 'preview-collision')
    })

    test('移动到空位 → preview-collision 集合为空', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')

        move(handler, { x: 1000, y: 400 })

        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'preview-collision')
    })

    test('碰撞后移动到不碰撞位置 → preview-collision 最后一次声明为空', async () => {
        const renderer = useRenderer()
        await clickNode(handler, 'node-g1')

        move(handler, { x: 350, y: 200 })
        move(handler, { x: 1000, y: 400 })

        const collisionDeclarations = vi
            .mocked(renderer.setOwnerClasses)
            .mock.calls.filter(([, , className]) => className === 'preview-collision')

        expect(collisionDeclarations.at(-1)![1]).toEqual([])
    })

    test('idle 时移动 → syncFromGraphData 不被调用', () => {
        const renderer = useRenderer()

        move(handler, { x: 300, y: 400 })
        move(handler, { x: 350, y: 350 })

        expect(renderer.syncFromGraphData).not.toHaveBeenCalled()
    })
})

describe('picked → idle 无碰撞放置', () => {
    let handler: ReturnType<typeof createMoveNodeTool>

    beforeEach(async () => {
        handler = createMoveNodeTool()
        handler.activate()

        move(handler, { x: 2000, y: 2000 })
        await clickNode(handler, 'node-g1')
    })

    test('无碰撞放置后节点位置写入 GraphData', async () => {
        const store = useGraphStore()
        const nodeBefore = store.graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(nodeBefore.position).toEqual({ x: 50, y: 200 })

        await clickAny(handler, { x: 2000, y: 2000 })

        const nodeAfter = store.graphView!.nodes.find((n) => n.id === 'node-g1')!
        expect(nodeAfter.position).toEqual({ x: 2000, y: 2000 })
    })

    test('无碰撞放置后两个视觉集合声明为空', async () => {
        const renderer = useRenderer()
        await clickAny(handler, { x: 2000, y: 2000 })

        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'move-picked')
        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'preview-collision')
    })

    test('无碰撞放置后工具仍激活、光标回到 crosshair、通知为空', async () => {
        await clickAny(handler, { x: 2000, y: 2000 })

        expect(handler.isActive).toBe(true)
        expect(handler.cursorClass).toBe('cursor-crosshair')
        expect(handler.notification).toBeNull()
    })
})

describe('cancelPick（弹回）', () => {
    let handler: ReturnType<typeof createMoveNodeTool>

    beforeEach(async () => {
        handler = createMoveNodeTool()
        handler.activate()

        move(handler, { x: 350, y: 200 })
        await clickNode(handler, 'node-g1')
        // 触发放置尝试 → 引擎检测到碰撞 → notification 非 null
        await clickAny(handler, { x: 350, y: 200 })
    })

    test('碰撞后 notification 非 null（前置条件验证）', () => {
        expect(handler.notification).not.toBeNull()
        expect(handler.notification!.visible).toBe(true)
        expect(handler.notification!.message).toContain('碰撞')
    })

    test('cancelPick 调用 syncFromGraphData(真实图)，node-g1 恢复 (50,200)', () => {
        const renderer = useRenderer()
        handler.notification!.onCancel()

        const calls = vi.mocked(renderer.syncFromGraphData).mock.calls
        expect(calls).toHaveLength(2)
        const realGraph = calls[1]![0]
        const g1 = realGraph.nodes.find((node: { id: string }) => node.id === 'node-g1')!
        expect(g1.position).toEqual({ x: 50, y: 200 })
    })

    test('cancelPick 把两个视觉集合声明为空并回到 crosshair', () => {
        const renderer = useRenderer()
        handler.notification!.onCancel()

        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'move-picked')
        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'preview-collision')
        expect(handler.cursorClass).toBe('cursor-crosshair')
        expect(handler.notification).toBeNull()
    })

    test('deactivate 在 picked 状态时触发弹回', () => {
        const renderer = useRenderer()
        handler.deactivate()

        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'move-picked')
        expect(renderer.setOwnerClasses).toHaveBeenCalledWith('move', [], 'preview-collision')
        expect(renderer.syncFromGraphData).toHaveBeenCalledTimes(2)
    })
})

describe('cursorClass / notification 计算属性', () => {
    test('未激活时 cursorClass 与 notification 都为 null', () => {
        const handler = createMoveNodeTool()
        expect(handler.cursorClass).toBeNull()
        expect(handler.notification).toBeNull()
    })

    test('激活且未拾取时 cursorClass 为 cursor-crosshair、notification 为 null', () => {
        const handler = createMoveNodeTool()
        handler.activate()
        expect(handler.cursorClass).toBe('cursor-crosshair')
        expect(handler.notification).toBeNull()
    })
})
