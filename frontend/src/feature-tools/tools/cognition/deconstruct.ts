/**
 * 解构（Deconstruct）工具：点击画布节点执行解构，单次操作完成后自动退出。
 *
 * @remarks
 * 不依赖 operation_controller，仅支持单节点、单图操作，无草稿、无预览。
 */

import { ref, computed } from 'vue'

import { deconstruct } from '@my-project/graph-engine'
import { onPointer } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import type { NodeId } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useToolMediator } from '@/feature-tools/mediator'

import type { ToolBindings, Tool } from '@/feature-tools/types'
import { TOP_TOOL } from '@/feature-tools/types'

export function useDeconstructTool(): Tool {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const mediator = useToolMediator()
    const inputState = useInputState()

    const isActive = ref(false)

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-deconstruct' : null
    })

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        isActive.value = false
    }

    /** 当前指针命中的节点 id。 */
    function currentTargetId(): string | null {
        return inputState.pointerState().targetId ?? null
    }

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
            source: 'deconstruct',
        })

        // 单次操作完成后自动退出
        mediator.deactivate()
    }

    function subTool(): string | null {
        return null
    }

    // ── 绑定 ──

    const bindings: ToolBindings = new Map<string, readonly Binding[]>([
        [
            TOP_TOOL,
            [
                onPointer('left', 'click', {
                    hit: 'node',
                    run: () => {
                        const nid = currentTargetId()
                        if (nid !== null) return deconstructNode(nid)
                    },
                }),
            ],
        ],
    ])

    // ── 公开 API ──

    return {
        id: 'deconstruct',
        get isActive() {
            return isActive.value
        },
        activate,
        deactivate,
        bindings,
        subTool,
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return null
        },
    }
}
