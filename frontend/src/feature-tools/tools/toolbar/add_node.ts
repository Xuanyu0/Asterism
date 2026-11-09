/**
 * 添加节点工具：支持实节点和虚节点两种变体。
 *
 * @remarks
 * 1. 移动绑定实时预览（previewAddNode）：光标下显示占位节点，碰撞时叠加 preview-collision 红色高亮。
 * 2. 占位节点必须带 add-node-preview class（events: 'no'），否则指针下方的命中会被占位节点污染，空白单击再也收不到。
 * 3. 空白单击将预览节点定格在模型位置并创建 DraftNode；confirm 前画布保留预览节点，提交后无缝替换为真实节点。
 * 4. onConfirmFloatingWindowEdit 先经 semantic_gate.gateNodeAddition（空标签 / 碰撞）→ 通过才写入；命中则保留 draft。
 * 5. 跟手来自移动绑定加 `useRenderer().toModelPosition`。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { gateNodeAddition } from '@/graph/use-case/semantic_gate'
import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { generateNodeId } from '@my-project/graph-engine'
import { useRenderer } from '@/cytoscape/useRenderer'
import { previewAddNode } from '@/feature-tools/preview/preview_engine'
import { onMove, onPointer } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import type { KnowledgeNodeData, KnowledgeNodeKind, NodeId, NodePosition } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'

import type { ToolBindings, ToolId, Tool, ToolNotification } from '../../types'
import { TOP_TOOL } from '../../types'

/**
 * 尚未提交到 GraphData 的节点草稿。
 *
 * @remarks
 * 规则：
 * - DraftNode 不属于 GraphData
 * - nodeId 是预览节点 ID（previewAddNode 生成），供浮空窗锚定到画布上的占位节点
 * - 用户确认前允许为空字段；关闭浮空窗后自动销毁
 */
export interface DraftNode {
    /** 预览节点 ID——画布上占位节点的锚定目标（浮空窗据此定位）。 */
    nodeId: string
    kind: KnowledgeNodeKind
    x: number
    y: number
    label: string
    summary: string
}

export function useAddNodeTool(kind: 'real' | 'virtual'): Tool {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { syncFromGraphData, setOwnerClasses, clearAllPreviews, toModelPosition } = useRenderer()
    const inputState = useInputState()

    const id: ToolId = kind === 'real' ? 'add-real-node' : 'add-virtual-node'

    const isActive = ref(false)
    const draftNode = ref<DraftNode | null>(null)

    /** 校验失败通知消息。null = 无通知。提交前 gate（碰撞 / 空标签）命中时设置，成功提交或取消时清除。 */
    const collisionMessage = ref<string | null>(null)

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-crosshair' : null
    })

    // 校验失败消息 → 工具通知面板（Graph.vue 消费 activeHandler.notification 渲染）。
    const notification = computed<ToolNotification | null>(() => {
        if (!isActive.value || collisionMessage.value === null) return null

        return {
            visible: true,
            message: collisionMessage.value,
            onCancel: () => {
                collisionMessage.value = null
            },
        }
    })

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        // 清理预览 class 并切回真实图
        clearAllPreviews('add-node')
        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }

        draftNode.value = null
        collisionMessage.value = null
        isActive.value = false
    }

    // ── 交互语义 ──

    /** 当前指针的模型坐标；点击定格与移动预览共用。 */
    function currentModelPosition(): NodePosition {
        return toModelPosition(inputState.pointerState().position)
    }

    function freezeDraft(pos: NodePosition): void {
        // 点击落定：定格预览节点在点击位置。若该位置碰撞，直接报错拒绝，不进入浮空窗编辑。
        const { collides, nodeId } = applyAddNodePreview(pos)

        if (collides) {
            collisionMessage.value = '该位置与已有节点碰撞，无法放置。'
            return
        }

        collisionMessage.value = null

        draftNode.value = {
            nodeId: nodeId ?? '',
            kind: kind as KnowledgeNodeKind,
            x: pos.x,
            y: pos.y,
            label: '',
            summary: '',
        }
    }

    async function onConfirmFloatingWindowEdit(label: string, summary: string): Promise<void> {
        if (!draftNode.value || !graphStore.graphView) {
            return
        }

        const trimmedLabel = label.trim()

        const node: KnowledgeNodeData = {
            role: 'knowledge',
            id: generateNodeId(),
            graphId: graphStore.graphView.id,
            kind,
            label: trimmedLabel,
            summary: summary.trim(),
            degree: 0,
            position: {
                x: draftNode.value.x,
                y: draftNode.value.y,
            },
        }

        // 提交前语义 gate（空标签 / 碰撞）：命中则不提交并保留 draft，让用户就地修改
        const gate = gateNodeAddition({
            graph: graphStore.graphView,
            node,
            nodeRadiusOverrides: computeNodeRadiusOverrides(graphStore.graphView),
        })
        if (gate.blocked) {
            collisionMessage.value = gate.message
            return
        }

        collisionMessage.value = null

        const validation = await operations.commitToCurrentGraph(
            [
                {
                    type: 'add_node',
                    node,
                },
            ],
            { source: id },
        )

        if (validation.valid) {
            draftNode.value = null
        }
    }

    function onCancelFloatingWindowEdit(): void {
        draftNode.value = null

        // 取消：清理预览节点并切回真实图（画布不再保留占位节点）
        clearAllPreviews('add-node')
        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }
    }

    function updateDraftNode(patch: Partial<DraftNode>): void {
        if (!draftNode.value) {
            return
        }

        draftNode.value = {
            ...draftNode.value,
            ...patch,
        }
    }

    // ── 实时预览 ──

    /**
     * 在当前光标位置应用添加节点预览：整图切到预览图（含占位节点），碰撞时叠加红色高亮。
     *
     * @param pos - 当前光标模型坐标
     * @returns collides 为该位置是否与已有节点碰撞；nodeId 为预览生成的占位节点 ID
     */
    function applyAddNodePreview(pos: NodePosition): {
        collides: boolean
        nodeId: string | null
    } {
        if (!graphStore.graphView) return { collides: false, nodeId: null }

        const { previewGraph, collides, nodeId } = previewAddNode(graphStore.graphView, pos, kind)

        syncFromGraphData(previewGraph)
        // add-node-preview class 带 events: 'no'，占位节点不参与命中，空白单击不会被污染
        declareAddNodeVisuals(nodeId, collides)

        return { collides, nodeId }
    }

    /**
     * 声明添加节点工具当前的视觉集合：占位节点与碰撞标记各为一个整体集合。
     *
     * @param nodeId - 预览占位节点 ID
     * @param collides - 该位置是否碰撞；无碰撞时碰撞集合为空，摘掉上一次的红框
     */
    function declareAddNodeVisuals(nodeId: NodeId, collides: boolean): void {
        setOwnerClasses('add-node', [nodeId], 'add-node-preview')
        setOwnerClasses('add-node', collides ? [nodeId] : [], 'preview-collision')
    }

    function subTool(): string | null {
        return null
    }

    // ── 绑定 ──

    const bindings: ToolBindings = new Map<string, readonly Binding[]>([
        [
            TOP_TOOL,
            [
                onPointer('left', 'click', { hit: 'none', run: () => freezeDraft(currentModelPosition()) }),
                onMove({
                    run: () => {
                        if (draftNode.value !== null) return
                        applyAddNodePreview(currentModelPosition())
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
        onConfirmFloatingWindowEdit,
        onCancelFloatingWindowEdit,
        get cursorClass() {
            return cursorClass.value
        },
        get notification() {
            return notification.value
        },
        get draftNode() {
            return draftNode.value
        },
        updateDraftNode,
    }
}
