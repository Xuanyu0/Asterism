/**
 * 解构（Deconstruct）工具：点击画布节点执行解构，单次操作完成后自动退出。
 *
 * @remarks
 * 不依赖 operation_controller，仅支持单节点、单图操作，无草稿、无预览。
 */

import { ref, computed } from 'vue'

import { deconstruct } from '@my-project/graph-engine'
import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { useToolMediator } from '@/feature-tools/mediator'
import { useInputState } from '@/input/input_state'

import type { NodeId } from '@my-project/graph-engine'

import type { ToolHandler, ToolId } from '@/feature-tools/types'

/** 解构工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface DeconstructToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 节点单击：解构该节点，提交完成后自动退出工具。 */
    deconstructAtPointer(): void | Promise<void>
}

let singleton: DeconstructToolAPI | null = null

/** 获取解构工具的全局懒单例，首次调用时经 createDeconstructTool 创建。 */
export function useDeconstructTool(): DeconstructToolAPI {
    if (!singleton) {
        singleton = createDeconstructTool()
    }
    return singleton
}

/** 创建解构工具实例；工厂供测试与多实例使用。 */
export function createDeconstructTool(): DeconstructToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const mediator = useToolMediator()
    const inputState = useInputState()
    const id: ToolId = 'deconstruct'

    const isActive = ref(false)

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-deconstruct' : null
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function deconstructAtPointer(): void | Promise<void> {
        const nodeId = targetIdAtPointer('node')
        if (nodeId === null) return
        return deconstructNode(nodeId)
    }

    // ── 交互语义 ──

    /**
     * 执行解构操作（compose → 校验 → 用例层提交 → 自取消）。
     *
     * @remarks
     * 委托引擎 deconstruct 产出 batches（判别联合），经用例层 commitBatches 提交，完成后自动退出。
     */
    async function deconstructNode(nodeId: NodeId): Promise<void> {
        if (!graphStore.graphView || !nodeId) {
            return
        }

        const result = deconstruct({
            nodeId,
            parentGraph: graphStore.graphView,
        })

        // compose 校验收口在用例层：失败则写 lastValidationResult 并阻断本次操作
        if (operations.reportComposeValidation(result.issues, 'node', nodeId)) {
            return
        }

        // 批次判别联合经用例层提交（父图 update_node + 子图 add_node 填充 + 图级 add_graph）
        await operations.commitBatches(result.batches, {
            source: id,
        })

        // 单次操作完成后自动退出
        mediator.deactivate()
    }

    function subTool(): string | null {
        return null
    }

    // ── 私有辅助 ──

    // 命中种类不符或缺 id 时走开发者通道上报，不让命令静默失败
    function targetIdAtPointer(expected: 'node' | 'edge'): string | null {
        const { hit, targetId } = inputState.pointerState()
        if (hit !== expected || !targetId) {
            reportToolHandlerRejection(id, new Error(`命令需要命中 ${expected}，实际 hit=${hit}、id=${targetId}`))
            return null
        }
        return targetId
    }

    // ── 公开 API ──

    return {
        // ── 生命周期 ──
        id,
        get isActive() {
            return isActive.value
        },
        activate,
        deactivate,
        subTool,

        // ── 供绑定表使用 ──
        deconstructAtPointer,

        // ── 视图消费 ──
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return null
        },
    }
}
