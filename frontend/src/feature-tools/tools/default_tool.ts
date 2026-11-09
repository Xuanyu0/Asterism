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
import { useCanvasFocus } from '@/composables/useCanvasFocus'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { useRenderer } from '@/cytoscape/useRenderer'
import { onHover, onPointer } from '@/input/binding_builders'
import { useInputState } from '@/input/input_state'

import type { NodeData, EdgeData, KnowledgeNodeData, NodeId, EdgeId } from '@my-project/graph-engine'
import type { Binding } from '@/input/types'
import type { ToolBindings, Tool, ToolId } from '../types'
import { TOP_TOOL } from '../types'

/** 创建默认工具 handler。 */
export function useDefaultTool(): Tool {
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

    // ── 交互语义 ──

    /** 当前指针命中的元素 id；空白命中时为 null。 */
    function currentTargetId(): string | null {
        return inputState.pointerState().targetId ?? null
    }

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

    /** 声明标签聚焦：命中元素就声明它，否则清空。 */
    function declareFocus(elementId: string | null): void {
        setOwnerClasses('hover', elementId === null ? [] : [elementId], 'label-focus')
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

    // ── 绑定 ──

    const bindings: ToolBindings = new Map<string, readonly Binding[]>([
        [
            TOP_TOOL,
            [
                onPointer('left', 'click', {
                    hit: 'node',
                    run: () => {
                        const nid = currentTargetId()
                        if (nid !== null) openNodeWindow(nid)
                    },
                }),
                onPointer('left', 'click', {
                    hit: 'edge',
                    run: () => {
                        const eid = currentTargetId()
                        if (eid !== null) openEdgeWindow(eid)
                    },
                }),
                onPointer('left', 'double-click', {
                    hit: 'node',
                    run: () => {
                        const nid = currentTargetId()
                        if (nid !== null) return navigate(nid)
                    },
                }),
                onHover({ hit: 'node', run: (event) => declareFocus(event.id ?? null) }),
                onHover({ hit: 'edge', run: () => declareFocus(null) }),
                onHover({ hit: 'none', run: () => declareFocus(null) }),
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
