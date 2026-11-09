/**
 * 折叠/展开工具。
 *
 * @remarks
 * 1. 检查目标节点是否已被折叠：已折叠 → expand_dependency；未折叠 → collapse_dependency。
 * 2. 折叠分支提交前经 semantic_gate.gateDependencyCollapse 校验依赖域；命中则不提交并经 notification 提示。
 * 3. 展开分支无折叠前提，不做 gate。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { gateDependencyCollapse } from '@/graph/use-case/semantic_gate'
import { onPointer } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import type { NodeId } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import type { ToolBindings, ToolId, Tool, ToolNotification } from '../../types'
import { TOP_TOOL } from '../../types'

export function useFoldTool(): Tool {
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

    // ── 交互语义 ──

    /** 当前指针命中的节点 id。 */
    function currentTargetId(): string | null {
        return inputState.pointerState().targetId ?? null
    }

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

    // ── 绑定 ──

    const bindings: ToolBindings = new Map<string, readonly Binding[]>([
        [
            TOP_TOOL,
            [
                onPointer('left', 'click', {
                    hit: 'node',
                    run: () => {
                        const nid = currentTargetId()
                        if (nid !== null) return toggleFold(nid)
                    },
                }),
            ],
        ],
    ])

    // ── 公开 API ──

    return {
        id,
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
            return notification.value
        },
    }
}
