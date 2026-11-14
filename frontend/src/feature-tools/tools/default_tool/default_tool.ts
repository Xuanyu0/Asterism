/**
 * 默认工具：其他工具都没激活时一定处于激活态的工具。
 *
 * @remarks
 * 启动时 + `mediator.deactivate()` 会触发默认工具的激活。
 * 画布级悬停聚焦下沉在本工具的绑定里：只在默认工具激活时生效，停用时清空。
 */

import { ref } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { reportToolHandlerRejection } from '@/graph/utils/data_integrity_reporter'
import { useCanvasFocus } from '@/composables/useCanvasFocus'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { useRenderer } from '@/cytoscape/useRenderer'
import { useInputState } from '@/input/input_state'

import type { NodeData, EdgeData, KnowledgeNodeData, NodeId, EdgeId } from '@my-project/graph-engine'
import type { ToolHandler, ToolId } from '../../types'

/** 默认工具的对外 API：在 ToolHandler 契约上追加供绑定表使用的命令与视图消费成员。 */
export interface DefaultToolAPI extends ToolHandler {
    // ── 供绑定表使用 ──
    /** 节点单击：打开该节点的浮空窗。 */
    openNodeAtPointer(): void
    /** 边单击：打开该边的浮空窗。 */
    openEdgeAtPointer(): void
    /** 节点双击：按引用节点优先、抽象节点次之的顺序导航到关联图谱。 */
    navigateAtPointer(): void | Promise<void>
    /** 声明标签聚焦的元素；传 null 表示清空。 */
    declareFocus(elementId: string | null): void

    // ── 视图消费 ──
    /** 浮空窗当前展示的节点或边；null = 无浮空窗。 */
    readonly floatingWindowData: NodeData | EdgeData | null
    /** 浮空窗确认：写入 label（知识节点另写 summary），校验失败返回 false 并保留浮空窗。 */
    onConfirmFloatingWindowEdit(label: string, summary: string): Promise<boolean>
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
    const { setOwnerClasses } = useRenderer()
    const inputState = useInputState()
    const id: ToolId = 'default'

    const isActive = ref(false)

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        declareFocus(null)
        isActive.value = false
    }

    // ── 供绑定表使用 ──

    function openNodeAtPointer(): void {
        const nodeId = targetIdAtPointer('node')
        if (nodeId === null) return
        openNodeWindow(nodeId)
    }

    function openEdgeAtPointer(): void {
        const edgeId = targetIdAtPointer('edge')
        if (edgeId === null) return
        openEdgeWindow(edgeId)
    }

    function navigateAtPointer(): void | Promise<void> {
        const nodeId = targetIdAtPointer('node')
        if (nodeId === null) return
        return navigate(nodeId)
    }

    /** 声明标签聚焦：命中元素就声明它，否则清空。 */
    function declareFocus(elementId: string | null): void {
        setOwnerClasses('hover', elementId === null ? [] : [elementId], 'label-focus')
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
     * 处理节点双击——按优先级导航到关联图谱。
     *
     * @remarks
     * 1. 引用节点（有 sourceGraphId）→ 跳转到源节点所在图。
     * 2. 抽象节点（有 childGraphId）→ 跳转子图。
     * 3. 其余节点 → 无操作。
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
     * 将浮空窗编辑结果写入 GraphData。读取浮空窗单例的展示数据获取原实体。
     *
     * @remarks
     * 1. 校验通过后关闭浮空窗并返回 true。
     * 2. 校验失败时浮空窗保留，返回 false。
     */
    async function onConfirmFloatingWindowEdit(label: string, summary: string): Promise<boolean> {
        const data = floatingWindow.floatingData.value
        if (!data || !graphStore.graphView) {
            return false
        }

        // floatingData 经 shallowRef 持有，value 保持 raw——引擎 reversal 的 structuredClone 可直接处理
        if (isEdgeData(data)) {
            // 更新时剔除原有的 updatedAt，时间由 commitBatchToGraphs 注入
            const { updatedAt: _updatedAt, ...edgeData } = data
            const edge: EdgeData = { ...edgeData, label }

            const validation = await operations.commitToCurrentGraph([{ type: 'update_edge', edge }], { source: id })

            if (!validation.valid) {
                return false
            }

            floatingWindow.close()
            return true
        }

        // 同边分支：剔除原有 updatedAt，时间由 commitBatchToGraphs 注入
        const { updatedAt: _updatedAt, ...nodeData } = data
        const node: NodeData = { ...nodeData, label }

        if (data.role === 'knowledge') {
            ;(node as KnowledgeNodeData).summary = summary
        }

        const validation = await operations.commitToCurrentGraph([{ type: 'update_node', node }], { source: id })

        if (!validation.valid) {
            return false
        }

        floatingWindow.close()
        return true
    }

    function subTool(): string | null {
        return null
    }

    // ── 私有辅助 ──

    function isEdgeData(data: NodeData | EdgeData): data is EdgeData {
        return 'source' in data && 'target' in data
    }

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
    }
}
