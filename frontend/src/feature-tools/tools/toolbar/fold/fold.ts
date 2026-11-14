/**
 * 折叠/展开工具。
 *
 * @remarks
 * 1. 检查目标节点是否已被折叠：已折叠 → expand_dependency；未折叠 → collapse_dependency。
 * 2. 折叠分支提交前经 semantic_gate.gateDependencyCollapse 校验依赖域；命中则不提交并经 notification 提示。
 * 3. 展开分支无折叠前提，不做 gate。
 * 4. 入口刻意隐藏：toolbar/config 的条目带 `visible: false`；工具与绑定表保留，去掉该标记即可恢复入口。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { gateDependencyCollapse } from '@/graph/use-case/semantic_gate'
import { useInputState } from '@/input/input_state'

import type { NodeId } from '@my-project/graph-engine'

import type { ToolId, ToolHandler, ToolNotification } from '../../../types'

/** 折叠工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令。 */
export interface FoldToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 节点单击：按该节点当前折叠状态折叠或展开。 */
    toggleFoldAtPointer(): void | Promise<void>
}

let singleton: FoldToolAPI | null = null

/** 获取折叠工具的全局懒单例，首次调用时经 createFoldTool 创建。 */
export function useFoldTool(): FoldToolAPI {
    if (!singleton) {
        singleton = createFoldTool()
    }
    return singleton
}

/** 创建折叠工具实例；工厂供测试与多实例使用。 */
export function createFoldTool(): FoldToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const inputState = useInputState()
    const id: ToolId = 'fold'

    const isActive = ref(false)

    /** 折叠 gate 命中的消息。null = 无通知。 */
    const gateMessage = ref<string | null>(null)

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-pointer' : null
    })

    const notification = computed<ToolNotification | null>(() => {
        if (!isActive.value || gateMessage.value === null) return null

        return {
            visible: true,
            message: gateMessage.value,
            onCancel: () => {
                gateMessage.value = null
            },
        }
    })

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        gateMessage.value = null
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function toggleFoldAtPointer(): void | Promise<void> {
        const nodeId = targetIdAtPointer('node')
        if (nodeId === null) return
        return toggleFold(nodeId)
    }

    // ── 交互语义 ──

    async function toggleFold(nodeId: NodeId): Promise<void> {
        if (!graphStore.graphView) {
            return
        }

        const foldedDeps = graphStore.graphView.cognitiveState.foldedDependencies
        const isFolded = foldedDeps.some((f) => f.targetNodeId === nodeId)

        // 仅折叠分支做语义 gate：展开无折叠前提，且前提可随中间编辑失效，不应因此拦下展开
        if (!isFolded) {
            const gate = gateDependencyCollapse({ graph: graphStore.graphView, targetNodeId: nodeId })
            if (gate.blocked) {
                gateMessage.value = gate.message
                return
            }
        }

        gateMessage.value = null

        const operationType = isFolded ? ('expand_dependency' as const) : ('collapse_dependency' as const)

        await operations.commitToCurrentGraph(
            [
                {
                    type: operationType,
                    targetNodeId: nodeId,
                },
            ],
            { source: id },
        )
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
        toggleFoldAtPointer,

        // ── 视图消费 ──
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
    }
}
