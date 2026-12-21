/**
 * 默认工具：其他工具都没激活时一定处于激活态的工具。
 *
 * @remarks
 * 画布级悬停聚焦下沉在本工具的绑定里：只在默认工具激活时生效，停用时清空。
 */

import { ref } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useCanvasFocus } from '@/composables/useCanvasFocus'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { declareFocusStyle } from '@/feature-tools/capabilities/visual-effect/declare_styles'
import { presentCanvasFeedback } from '@/feature-tools/ui/binding-ui/feedback/canvas_feedback'

import type { EventRuntimeData } from '@/input/types'
import type { NodeData, EdgeData, KnowledgeNodeData, NodeId, EdgeId } from '@my-project/graph-engine'
import type { ToolHandler, ToolId } from '../../types'

/** 默认工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令与视图消费成员。 */
export interface DefaultToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 节点单击：打开该节点的浮空窗。 */
    openNodeAtPointer(data: EventRuntimeData): void
    /** 边单击：打开该边的浮空窗。 */
    openEdgeAtPointer(data: EventRuntimeData): void
    /** 节点双击：按引用节点优先、抽象节点次之的顺序导航到关联图谱。 */
    navigateAtPointer(data: EventRuntimeData): void | Promise<void>
    /** 按悬停命中声明标签聚焦：命中节点则聚焦，其余清空。 */
    declareFocus(data: EventRuntimeData): void

    // ── 视图消费 ──
    /** 浮空窗当前展示的节点或边；null 表示无浮空窗。 */
    readonly floatingWindowData: NodeData | EdgeData | null
    /** 浮空窗确认：写入 label（知识节点另写 summary），校验失败返回 false 并保留浮空窗。 */
    onConfirmFloatingWindowEdit(label: string, summary: string): Promise<boolean>
    /** 浮空窗取消编辑：关闭浮空窗并提示已取消。 */
    onCancelFloatingWindowEdit(): void
}

let singleton: DefaultToolAPI | null = null

/** 获取默认工具的全局懒单例，首次调用时经 createDefaultTool 创建。 */
export function useDefaultTool(): DefaultToolAPI {
    if (!singleton) {
        singleton = createDefaultTool()
    }
    return singleton
}

/** 创建默认工具实例；工厂供测试与多实例使用。 */
export function createDefaultTool(): DefaultToolAPI {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const canvasFocus = useCanvasFocus()
    const floatingWindow = useFloatingWindow()
    const id: ToolId = 'default'

    const isActive = ref(false)

    /** 当前聚焦的节点；null 表示没有。用于离开时声明清除态。 */
    let focusedElementId: string | null = null

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        // 工具停用：直接撤销聚焦声明，不再播放淡回过渡
        declareFocusStyle('hover', [], 'label')
        declareFocusStyle('hover-clear', [], 'label-clear')
        focusedElementId = null
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function openNodeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return
        openNodeWindow(hit.id)
    }

    function openEdgeAtPointer(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        if (hit.kind !== 'edge') return
        openEdgeWindow(hit.id)
    }

    function navigateAtPointer(data: EventRuntimeData): void | Promise<void> {
        const hit = data.pointer.hit
        if (hit.kind !== 'node') return
        return navigate(hit.id)
    }

    /** 按悬停命中声明标签聚焦：命中节点就聚焦它，其余（边 / 未识别）清空。 */
    function declareFocus(data: EventRuntimeData): void {
        const hit = data.pointer.hit
        applyFocus(hit.kind === 'node' ? hit.id : null)
    }

    // ── 交互语义 ──

    function openNodeWindow(nodeId: NodeId): void {
        const node = graphStore.graphView?.nodes.find((n) => n.id === nodeId)
        if (node) {
            floatingWindow.open(node)
        }
    }

    function openEdgeWindow(edgeId: EdgeId): void {
        const edge = graphStore.graphView?.edges.find((e) => e.id === edgeId)
        if (edge) {
            floatingWindow.open(edge)
        }
    }

    /**
     * 处理节点双击：按优先级导航到关联图谱。
     *
     * @remarks
     * 1. 引用节点（有 sourceGraphId）：跳转到源节点所在图。
     * 2. 抽象节点（有 childGraphId）：跳转子图。
     * 3. 其余节点：无操作。
     * 4. 打开目标图后若有 focusNodeId，请求画布聚焦该节点。
     */
    async function navigate(nodeId: NodeId): Promise<void> {
        if (!graphStore.graphView) return

        const node = graphStore.graphView.nodes.find((n) => n.id === nodeId)
        if (!node) return

        // 按优先级决定导航目标
        let targetGraphId: string | undefined
        let focusNodeId: string | undefined

        if (node.role === 'reference' && node.sourceGraphId) {
            targetGraphId = node.sourceGraphId
            focusNodeId = node.sourceNodeId
        } else if (node.role === 'knowledge' && node.childGraphId) {
            targetGraphId = node.childGraphId
        } else {
            return
        }

        floatingWindow.close()

        if (!(await graphStore.loadGraphToView(targetGraphId))) return

        if (focusNodeId) {
            canvasFocus.requestCanvasFocus(focusNodeId)
        }
    }

    // ── 浮空窗确认 ──

    /**
     * 将浮空窗编辑结果写入 GraphData。
     *
     * @remarks
     * 从浮空窗单例的展示数据读出要编辑的目标，提交前校验目标属于当前图；
     * 来源图与当前图不一致、或目标节点/边已不在当前图时，关闭浮空窗并放弃编辑，不提交。
     * 写入只基于当前图中的目标更新 label（知识节点另写 summary），不携带旧快照的
     * graphId / position 等字段。
     * 1. 校验通过后关闭浮空窗、提示 Saved 并返回 true。
     * 2. 提交校验失败时保留浮空窗，返回 false 且不提示。
     * 3. 无浮空窗数据或无当前图时返回 false 且不提示。
     */
    async function onConfirmFloatingWindowEdit(label: string, summary: string): Promise<boolean> {
        const data = floatingWindow.floatingData.value
        const currentGraph = graphStore.graphView
        if (!data || !currentGraph) {
            return false
        }

        // 浮空窗数据来自旧图：切图后旧编辑作废，关闭浮空窗且不提交
        if (data.graphId !== currentGraph.id) {
            floatingWindow.close()
            return false
        }

        // 提交是异步的：记下目标 id，收尾只在窗口仍展示它时关闭，避免误关期间新打开的元素
        const targetId = data.id

        if (isEdgeData(data)) {
            const currentEdge = currentGraph.edges.find((edge) => edge.id === targetId)
            if (!currentEdge) {
                // 目标边已不在当前图：旧编辑作废，关闭浮空窗且不提交
                floatingWindow.close()
                return false
            }

            // 基于当前图目标边更新 label；剔除 updatedAt，时间由 commitBatchToGraphs 注入
            const { updatedAt: _updatedAt, ...edgeData } = currentEdge
            const edge: EdgeData = { ...edgeData, label }

            const validation = await operations.commitToCurrentGraph([{ type: 'update_edge', edge }], { source: id })

            if (!validation.valid) {
                return false
            }

            floatingWindow.closeIfCurrent(targetId)
            showSavedFeedback()
            return true
        }

        const currentNode = currentGraph.nodes.find((node) => node.id === targetId)
        if (!currentNode) {
            // 目标节点已不在当前图：旧编辑作废，关闭浮空窗且不提交
            floatingWindow.close()
            return false
        }

        // 节点分支：剔除当前节点的 updatedAt，时间由 commitBatchToGraphs 注入
        const { updatedAt: _updatedAt, ...nodeData } = currentNode
        const node: NodeData = { ...nodeData, label }

        if (currentNode.role === 'knowledge') {
            ;(node as KnowledgeNodeData).summary = summary
        }

        const validation = await operations.commitToCurrentGraph([{ type: 'update_node', node }], { source: id })

        if (!validation.valid) {
            return false
        }

        floatingWindow.closeIfCurrent(targetId)
        showSavedFeedback()
        return true
    }

    /** 浮空窗取消编辑：关闭浮空窗并提示已取消。 */
    function onCancelFloatingWindowEdit(): void {
        floatingWindow.close()
        showCanceledFeedback()
    }

    function subTool(): string | null {
        return null
    }

    // ── 私有辅助 ──

    const option = {
        floatUpPx: 25,
        floatUpMs: 600,
        holdMs: 1200,
        fadeMs: 400,
        offsetPx: 18,
        fontSizePx: 14,
    }

    /** 编辑确认成功，呈现 Saved 提示 */
    function showSavedFeedback(): void {
        presentCanvasFeedback('Saved', '#0EA5E9', option)
    }

    /** 编辑取消，呈现 Canceled 提示 */
    function showCanceledFeedback(): void {
        presentCanvasFeedback('Canceled', undefined, option)
    }

    function isEdgeData(data: NodeData | EdgeData): data is EdgeData {
        return 'source' in data && 'target' in data
    }

    /**
     * 切换标签聚焦：旧焦点淡回基础透明度，新焦点淡入。
     *
     * @remarks
     * 焦点移出与移入各用一个 owner，避免同一次声明把旧焦点的清除态一并抹掉。
     *
     * @param elementId - 新焦点；null 表示清空
     */
    function applyFocus(elementId: string | null): void {
        if (focusedElementId === elementId) return

        if (focusedElementId !== null) {
            declareFocusStyle('hover-clear', [focusedElementId], 'label-clear')
        }

        declareFocusStyle('hover', elementId === null ? [] : [elementId], 'label')
        focusedElementId = elementId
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
        openNodeAtPointer,
        openEdgeAtPointer,
        navigateAtPointer,
        declareFocus,

        // ── 视图消费 ──
        get cursorClass() {
            return null
        },
        get notification() {
            return null
        },
        get floatingWindowData() {
            return floatingWindow.floatingData.value
        },
        onConfirmFloatingWindowEdit,
        onCancelFloatingWindowEdit,
    }
}
