/**
 * 默认工具 ToolHandler。
 * 无其他工具激活时自动生效。
 */

import { ref } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { useCanvasFocus } from '@/composables/useCanvasFocus'
import { useFloatingWindow } from '@/composables/useFloatingWindow'

import type { NodeData, EdgeData, KnowledgeNodeData, NodeId, EdgeId } from '@my-project/graph-engine'
import type { ToolHandler, ToolId } from './types'

/**
 * 创建默认工具 handler。
 * @remarks
 * 启动时 + `mediator.deactivate()` 会触发默认工具的激活
 */
export function useDefaultTool(): ToolHandler {
    const graphStore = useGraphStore()
    const operations = useGraphOperation()
    const canvasFocus = useCanvasFocus()
    const floatingWindow = useFloatingWindow()
    const id: ToolId = 'default'

    const isActive = ref(false)

    // ── 生命周期 ──

    function activate(): void {
        isActive.value = true
    }

    function deactivate(): void {
        isActive.value = false
    }

    // ── 画布事件 ──

    function onNodeClick(nodeId: NodeId): void {
        const node = graphStore.graphView?.nodes.find((n) => n.id === nodeId)
        if (node) {
            floatingWindow.open(node)
        }
    }

    function onEdgeClick(edgeId: EdgeId): void {
        const edge = graphStore.graphView?.edges.find((e) => e.id === edgeId)
        if (edge) {
            floatingWindow.open(edge)
        }
    }

    /**
     * 处理节点双击——按优先级导航到关联图谱。
     * @remarks
     * 1. 引用节点→ 跳转到源节点所在图。
     * 2. 抽象节点（有 childGraphId）→ 跳转子图。
     * 3. 其余节点 → 无操作。
     * 5. 打开目标图后若有 focusNodeId，请求画布聚焦该节点。
     * 6. 本函数不检查 activeToolId——由 Graph.vue 的调用者完成。
     */
    async function onNodeDoubleClick(nodeId: NodeId): Promise<void> {
        if (!graphStore.graphView) return

        const node = graphStore.graphView.nodes.find((n) => n.id === nodeId)
        if (!node) return

        // 按优先级决定导航目标
        let targetGraphId: string | undefined
        let focusNodeId: string | undefined

        if (node.role === 'reference' && node.sourceGraphId) {
            targetGraphId = node.sourceGraphId
            focusNodeId = node.sourceNodeId
        }
        else if (node.role === 'knowledge' && node.childGraphId) {
            targetGraphId = node.childGraphId
        }
        else {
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
     * 将浮空窗编辑结果写入 GraphData。读取浮空窗单例的展示数据获取原实体，
     * @remarks
     * 1. 校验通过后关闭浮空窗并返回 true。
     * 2. 校验失败时浮空窗保留，返回 false。
     */
    async function onConfirm(label: string, summary: string): Promise<boolean> {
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

    // ── 私有辅助 ──
    function isEdgeData(data: NodeData | EdgeData): data is EdgeData {
        return 'source' in data && 'target' in data
    }

    // ── 公开 API ──

    return {
        id,
        get isActive() {
            return isActive.value
        },
        activate,
        deactivate,
        onNodeClick,
        onEdgeClick,
        onNodeDoubleClick,
        onConfirm,
        get floatingWindowData() {
            return floatingWindow.floatingData.value
        },
        get cursorClass() {
            return null
        },
        get notification() {
            return null
        },
    }
}
