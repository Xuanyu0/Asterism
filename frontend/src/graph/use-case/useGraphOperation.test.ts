/**
 * useGraphOperation.test.ts
 *
 * 功能：
 *     工具层图操作用例（useGraphOperation）的集成测试。
 *     覆盖单例性、commitToCurrentGraph 提交 + 校验同步 + 原样透传、reportComposeValidation 上报收口、
 *     clearValidationResult 校验清理。
 *
 * 规则：
 *     1. 使用金牌图（graph-golden）作为测试数据。
 *     2. 用例层为模块级单例，方法调用时解析当前 store 单例——每用例独立 store，
 *        各测试通过重新写入并加载金牌图复位状态。
 */

import { useGraphStore, resetGraphStoreForTests, setGraphViewIdForTests } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { commitGraphs } from '@/persistence'
import * as medium from '@/persistence/medium/indexed_db'
import { createGoldenTestGraphV2, createNode } from '@/dev/test_case_factory'
import { useGraphOperation } from './useGraphOperation'

import type { GraphId, NodeId } from '@my-project/graph-engine'
import type { GraphOperationAPI } from './useGraphOperation'

describe('useGraphOperation', () => {
    let operations: GraphOperationAPI
    let store: ReturnType<typeof useGraphStore>

    beforeEach(async () => {
        resetGraphStoreForTests()
        await medium.resetMediumForTests()
        const golden = await createGoldenTestGraphV2()
        await commitGraphs({ upserts: [golden], deletes: [] })
        // loadGraphToView 不再负责注册——先全量注册所有持久化图
        await useLifecycle().registerAllGraphs()
        store = useGraphStore()
        await store.loadGraphToView(golden.id)
        operations = useGraphOperation()
    })

    test('模块级单例：多次调用返回同一实例', async () => {
        const another = useGraphOperation()
        expect(another).toBe(operations)
    })

    test('commitToCurrentGraph 提交后同步 lastValidationResult 并原样返回校验结果', async () => {
        const nodeCountBefore = store.graphView!.nodes.length

        const validation = await operations.commitToCurrentGraph([
            {
                type: 'add_node',
                node: {
                    id: 'node-new' as NodeId,
                    graphId: store.graphView!.id,
                    role: 'knowledge' as const,
                    kind: 'real' as const,
                    label: '新增节点',
                    degree: 0,
                    // 远离既有节点，避免触发碰撞校验
                    position: { x: 5000, y: 5000 },
                },
            },
        ])

        expect(validation.valid).toBe(true)
        // store 中的校验结果是响应式包装，用深度相等验证"原样同步"
        expect(store.lastValidationResult).toEqual(validation)
        expect(store.graphView!.nodes.length).toBe(nodeCountBefore + 1)
    })

    test('并发两次 commitToCurrentGraph 添加节点均保留，且连续两次 undo 均成功', async () => {
        const graphId = store.graphView!.id
        const nodeCountBefore = store.graphView!.nodes.length

        const realWriteBatchAtomically = medium.writeBatchAtomically
        let releaseFirstWrite!: () => void
        const firstWriteGate = new Promise<void>((resolve) => {
            releaseFirstWrite = resolve
        })
        const writeSpy = vi.spyOn(medium, 'writeBatchAtomically').mockImplementationOnce(async (writes, removes) => {
            await firstWriteGate
            return realWriteBatchAtomically(writes, removes)
        })

        const first = operations.commitToCurrentGraph([
            {
                type: 'add_node',
                node: createNode({
                    id: 'node-concurrent-a' as NodeId,
                    graphId,
                    label: '并发节点 A',
                    position: { x: 5000, y: 5000 },
                }),
            },
        ])
        const second = operations.commitToCurrentGraph([
            {
                type: 'add_node',
                node: createNode({
                    id: 'node-concurrent-b' as NodeId,
                    graphId,
                    label: '并发节点 B',
                    position: { x: 5400, y: 5000 },
                }),
            },
        ])

        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(writeSpy).toHaveBeenCalledTimes(1)
        expect(store.graphView!.nodes).toHaveLength(nodeCountBefore)

        releaseFirstWrite()
        const [firstValidation, secondValidation] = await Promise.all([first, second])

        expect(firstValidation.valid).toBe(true)
        expect(secondValidation.valid).toBe(true)
        const nodeIds = store.graphView!.nodes.map((node) => node.id)
        expect(nodeIds).toContain('node-concurrent-a')
        expect(nodeIds).toContain('node-concurrent-b')

        expect(await store.undo()).toBe(true)
        expect(await store.undo()).toBe(true)
        const nodeIdsAfterUndo = store.graphView!.nodes.map((node) => node.id)
        expect(nodeIdsAfterUndo).not.toContain('node-concurrent-a')
        expect(nodeIdsAfterUndo).not.toContain('node-concurrent-b')
        expect(store.graphView!.nodes).toHaveLength(nodeCountBefore)
        expect(store.operationLog.cursor).toBe(-1)
    })

    test('commitToCurrentGraph 校验失败时同步失败结果且不改动图', async () => {
        const nodeCountBefore = store.graphView!.nodes.length

        const validation = await operations.commitToCurrentGraph([
            {
                type: 'delete_node',
                nodeId: 'node-nonexistent' as NodeId,
            },
        ])

        expect(validation.valid).toBe(false)
        expect(store.lastValidationResult).toEqual(validation)
        expect(store.lastValidationResult!.issues[0]?.code).toBe('NODE_NOT_FOUND')
        expect(store.graphView!.nodes.length).toBe(nodeCountBefore)
    })

    test('reportComposeValidation 含 error → 写 lastValidationResult 并返回 true', async () => {
        const failed = operations.reportComposeValidation(
            [
                {
                    severity: 'error',
                    code: 'EMPTY_LABEL',
                    message: '节点标签不能为空。',
                },
            ],
            'node',
            'node-1' as NodeId,
        )

        expect(failed).toBe(true)
        expect(store.lastValidationResult).toEqual({
            valid: false,
            issues: [
                {
                    severity: 'error',
                    code: 'EMPTY_LABEL',
                    message: '节点标签不能为空。',
                    targetType: 'node',
                    targetId: 'node-1',
                },
            ],
        })
    })

    test('reportComposeValidation 无 error → 不写 lastValidationResult 并返回 false', async () => {
        const failed = operations.reportComposeValidation([], 'graph')

        expect(failed).toBe(false)
        expect(store.lastValidationResult).toBeNull()
    })

    test('无当前图时 commitToCurrentGraph 抛错（编程错误通道）', async () => {
        // store 无公开卸载入口，经测试接缝置空 graphViewId 模拟无图状态
        setGraphViewIdForTests(null)

        await expect(operations.commitToCurrentGraph([])).rejects.toThrow()
    })

    test('commitToCurrentGraph 经 commitBatchToGraphs 提交（不再经单图包装）', async () => {
        const spy = vi.spyOn(store, 'commitBatchToGraphs')

        const validation = await operations.commitToCurrentGraph([
            {
                type: 'add_node',
                node: {
                    id: 'node-spy' as NodeId,
                    graphId: store.graphView!.id,
                    role: 'knowledge' as const,
                    kind: 'real' as const,
                    label: '提交测试',
                    degree: 0,
                    position: { x: 5000, y: 5000 },
                },
            },
        ])

        expect(spy).toHaveBeenCalledTimes(1)
        expect(validation.valid).toBe(true)
        spy.mockRestore()
    })

    test('makeLookup 构造跨图查询函数', async () => {
        const lookup = operations.makeLookup()

        expect(lookup('graph-golden' as GraphId)?.title).toBe('金牌测试图')
        expect(lookup('graph-nonexistent' as GraphId)).toBeUndefined()
    })

    test('clearValidationResult 置空 lastValidationResult', async () => {
        store.lastValidationResult = { valid: false, issues: [] }

        operations.clearValidationResult()

        expect(store.lastValidationResult).toBeNull()
    })
})
