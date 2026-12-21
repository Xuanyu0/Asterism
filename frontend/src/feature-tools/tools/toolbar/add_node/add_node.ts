/**
 * 添加节点工具：支持实节点和虚节点两种变体。
 *
 * @remarks
 * 1. 移动绑定实时预览（previewAddNode）：光标下显示占位节点，碰撞时叠加警示边框。
 * 2. 占位声明带 events: 'no'，否则指针下方的命中会被占位节点污染，空白单击再也收不到。
 * 3. 空白单击将预览节点定格在模型位置并创建 DraftNode；confirm 前画布保留预览节点，提交后无缝替换为真实节点。
 * 4. onConfirmFloatingWindowEdit 先经 semantic_gate.gateNodeAddition（碰撞）校验，通过才写入；命中则保留 draft。
 * 5. 跟手用的模型坐标直接读观测里的 `modelPosition`，不回读输入状态、不调渲染层换算。
 * 6. 草稿存在时再次点击空白：保留草稿文本，并在新位置重放预览节点与草稿坐标；异步保存完成后只清理发起时那份草稿。
 */

import { ref, computed } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { gateNodeAddition } from '@/graph/use-case/semantic_gate'
import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { generateNodeId } from '@my-project/graph-engine'
import { useRenderer } from '@/cytoscape/useRenderer'
import { declarePlaceholderStyle, declareWarningStyle } from '@/feature-tools/capabilities/visual-effect/declare_styles'
import { previewAddNode } from '@/feature-tools/preview/preview_add_node'

import type { EventRuntimeData } from '@/input/types'
import type { KnowledgeNodeData, KnowledgeNodeKind, NodeId, NodePosition } from '@my-project/graph-engine'

import type { ToolId, ToolHandler, ToolNotification } from '../../../types'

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
    /** 预览节点 ID：画布上占位节点的锚定目标，浮空窗据此定位。 */
    nodeId: string
    kind: KnowledgeNodeKind
    x: number
    y: number
    label: string
    summary: string
}

/** 添加节点工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令与视图消费成员。 */
export interface AddNodeToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 在观测的模型坐标处定格占位节点并生成草稿；位置碰撞则提示用户。 */
    freezeDraftAtPointer(data: EventRuntimeData): void
    /** 无草稿时刷新观测模型坐标下的占位节点预览，有草稿时不动。 */
    previewDraftAtPointer(data: EventRuntimeData): void

    // ── 视图消费 ──
    /** 浮空窗编辑的节点草稿；null 表示无草稿、无浮空窗。 */
    readonly draftNode: DraftNode | null
    /** 把浮空窗字段的变更写回草稿。 */
    updateDraftNode(patch: Partial<DraftNode>): void
    /** 浮空窗确认：经语义 gate 后写入图数据；命中则保留草稿与浮空窗供就地修改。 */
    onConfirmFloatingWindowEdit(label: string, summary: string): Promise<void>
    /** 浮空窗取消：丢弃草稿并清掉画布上的占位节点。 */
    onCancelFloatingWindowEdit(): void
}

/** 按 kind 缓存的懒单例表；首次调用对应 kind 时才创建实例。 */
const singletons = new Map<'real' | 'virtual', AddNodeToolAPI>()

/**
 * 获取按 kind 缓存的添加节点工具懒单例。
 *
 * @param kind - 节点种类；不同 kind 返回不同实例
 */
export function useAddNodeTool(kind: 'real' | 'virtual'): AddNodeToolAPI {
    let instance = singletons.get(kind)
    if (!instance) {
        instance = createAddNodeTool(kind)
        singletons.set(kind, instance)
    }
    return instance
}

/**
 * 创建添加节点工具实例；工厂供测试与多实例使用。
 *
 * @param kind - 节点种类（real / virtual）
 */
export function createAddNodeTool(kind: 'real' | 'virtual'): AddNodeToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const { syncFromGraphData } = useRenderer()

    const id: ToolId = kind === 'real' ? 'add-real-node' : 'add-virtual-node'

    const isActive = ref(false)
    const draftNode = ref<DraftNode | null>(null)

    /** 校验失败通知消息。null 表示无通知。提交前 gate（碰撞）命中时设置，成功提交或取消时清除。 */
    const collisionMessage = ref<string | null>(null)

    /** 当前草稿的代次：每次新建或清空草稿都推进，异步保存回执据此只清发起时那份草稿。 */
    let draftGeneration = 0

    const cursorClass = computed<string | null>(() => {
        return isActive.value ? 'cursor-crosshair' : null
    })

    // 校验失败消息交给工具通知面板，Graph.vue 消费 activeHandler.notification 渲染。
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

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        // 清理占位与警示声明并切回真实图
        revokeVisuals()
        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }

        clearDraft()
        collisionMessage.value = null
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function freezeDraftAtPointer(data: EventRuntimeData): void {
        freezeDraft(data.pointer.modelPosition)
    }

    function previewDraftAtPointer(data: EventRuntimeData): void {
        if (draftNode.value !== null) return
        applyAddNodePreview(data.pointer.modelPosition)
    }

    // ── 交互语义 ──

    function freezeDraft(pos: NodePosition): void {
        const previousDraft = draftNode.value

        // 已有草稿时重新放置：保留已输入文本，在新点击位置重建预览与草稿坐标
        if (previousDraft !== null) {
            const graph = graphStore.graphView
            if (!graph) return

            const { previewGraph, collides, nodeId } = previewAddNode(graph, pos, kind)
            if (collides) {
                collisionMessage.value = '该位置与已有节点碰撞，无法放置。'
                return
            }

            collisionMessage.value = null
            syncFromGraphData(previewGraph)
            declareAddNodeVisuals(nodeId, collides)
            draftGeneration += 1
            draftNode.value = {
                ...previousDraft,
                nodeId: nodeId ?? '',
                x: pos.x,
                y: pos.y,
            }
            return
        }

        // 点击落定：定格预览节点在点击位置。若该位置碰撞，直接报错拒绝，不进入浮空窗编辑。
        const { collides, nodeId } = applyAddNodePreview(pos)

        if (collides) {
            collisionMessage.value = '该位置与已有节点碰撞，无法放置。'
            return
        }

        collisionMessage.value = null

        draftGeneration += 1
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
        const draft = draftNode.value
        if (!draft || !graphStore.graphView) {
            return
        }

        const confirmGeneration = draftGeneration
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
                x: draft.x,
                y: draft.y,
            },
        }

        // 提交前语义 gate（碰撞）：命中则不提交并保留 draft，让用户就地修改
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

        // 成功回执只清理发起时那份草稿：期间取消、停用或新建的草稿不受影响
        if (validation.valid && draftGeneration === confirmGeneration) {
            clearDraft()
        }
    }

    function onCancelFloatingWindowEdit(): void {
        clearDraft()

        // 取消：清理预览节点并切回真实图（画布不再保留占位节点）
        revokeVisuals()
        if (graphStore.graphView) {
            syncFromGraphData(graphStore.graphView)
        }
    }

    /** 清空当前草稿并推进代次，使在途保存的旧回执失效。 */
    function clearDraft(): void {
        if (draftNode.value === null) return
        draftGeneration += 1
        draftNode.value = null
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
        // 占位声明带 events: 'no'，占位节点不参与命中，空白单击不会被污染
        declareAddNodeVisuals(nodeId, collides)

        return { collides, nodeId }
    }

    /**
     * 声明添加节点工具当前的视觉集合：占位与碰撞警示各占一个 owner。
     *
     * @param nodeId - 预览占位节点 ID
     * @param collides - 该位置是否碰撞；无碰撞时警示集合为空，摘掉上一次的红框
     */
    function declareAddNodeVisuals(nodeId: NodeId, collides: boolean): void {
        declarePlaceholderStyle('add-node', [nodeId], 'translucent', { motion: false }) // 预览节点每次移动都是新元素，立刻写 0.5 避免淡入
        declareWarningStyle('add-node-collision', collides ? [nodeId] : [], 'node', { motion: false })
    }

    /** 撤销本工具施加的全部视觉声明。 */
    function revokeVisuals(): void {
        declarePlaceholderStyle('add-node', [], 'translucent')
        declareWarningStyle('add-node-collision', [], 'node', { motion: false })
    }

    function subTool(): string | null {
        return null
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
        freezeDraftAtPointer,
        previewDraftAtPointer,

        // ── 视图消费 ──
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
        onConfirmFloatingWindowEdit,
        onCancelFloatingWindowEdit,
    }
}
