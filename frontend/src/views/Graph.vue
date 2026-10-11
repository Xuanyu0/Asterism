<script lang="ts" setup>
/**
 * 功能：
 *     Graph 页面组合层。
 *
 * 总体结构：
 *     1. 挂载 Cytoscape 容器
 *     2. 初始化 Cytoscape Renderer
 *     3. 监听 GraphData 变化并同步渲染
 *     4. 绑定 Cytoscape 语义交互事件（tap / cxttap / dblclick / mouseover / mouseout）
 *     5. 双击节点导航（引用节点→源图、抽象节点→子图）
 *     6. 挂载 GraphNodeWindow、GraphPermanentToolbar 与 GraphModeSelector
 */

import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'

import type { ComponentPublicInstance } from 'vue'
import type { NodeId } from '@my-project/graph-engine'

import { useGraphStore } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'

import { useRenderer } from '@/cytoscape/useRenderer.ts'
import { useCanvasFocus } from '@/composables/useCanvasFocus'
import { useToolMediator } from '@/feature-tools/mediator'
import { useDeconstructTool } from '@/feature-tools/cognition/deconstruct'

import GraphNodeWindow from '@/components/GraphFloatingWindow.vue'
import NotificationPanel from '@/components/NotificationPanel.vue'
import GraphPermanentToolbar from '@/components/GraphPermanentToolbar.vue'
import GraphModeSelector from '@/components/GraphModeSelector.vue'
import GraphNavigationCard from '@/components/GraphNavigationCard.vue'

const cyContainer = ref<HTMLDivElement | null>(null)

const graphStore = useGraphStore()
const renderer = useRenderer(cyContainer)
const canvasFocus = useCanvasFocus()
const mediator = useToolMediator()

/**
 * 根据当前激活工具决定画布光标样式。
 * @remarks
 * 所有工具光标由 mediator.activeHandler 的 cursorClass 统一提供。
 */
const cursorClasses = computed(() => {
    const toolCursor = mediator.activeHandler.value?.cursorClass
    if (toolCursor) {
        return { [toolCursor]: true }
    }
    return {}
})

/**
 * 临时快捷键接线：Ctrl+Z 撤销 / Ctrl+Shift+Z 或 Ctrl+Y 重做，
 */
async function handleUndoRedoKeydown(event: KeyboardEvent): Promise<void> {
    if (event.ctrlKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
            await useGraphOperation().redo()
        } else {
            await useGraphOperation().undo()
        }
        return
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        await useGraphOperation().redo()
    }
}

/**
 * 读取画布级操作的 error 校验问题。
 * @remarks
 * 1. 只显示 severity === 'error' 的 issues。
 * 2. 画布操作（Cognition / Arrangement）的错误在此显示。
 * @todo 
 * 这里的错误消息需要被统一
 */
const canvasErrorIssues = computed(() => {
    const validation = graphStore.lastValidationResult
    if (!validation || !validation.valid) {
        return validation?.issues.filter((issue) => issue.severity === 'error') ?? []
    }
    return []
})

/**
 * 存储错误信息
 * 存储错误优先于业务校验错误：有存储错误时错误面板只显示它，不显示业务校验问题。
 * @todo
 * 这里的错误信息的处理也要被统一
 */
const storageErrorMessage = computed(() => graphStore.storageError?.message ?? null)

/** 
 * 错误面板显隐
 * @todo
 * 这里可以考虑统一其他类型面板的消息并改名
 */
const errorPanelVisible = computed(() => storageErrorMessage.value !== null || canvasErrorIssues.value.length > 0)

/**
 * 编辑窗保存成功提示
 * @todo
 * same
 */
const saveNoticeVisible = ref(false)

const activeNotification = computed(() => mediator.activeHandler.value?.notification ?? null)

// 错误通知面板根元素
const errorPanelRef = ref<ComponentPublicInstance | null>(null)

/**
 * 错误通知面板的外部交互关闭：点击面板外任意处清空校验结果与存储错误
 * @remarks
 * 1. 点击目标在面板根元素内（含子孙）不清除
 * 2. 面板不可见时 $el 非 HTMLElement，点击任意处清错
 * @todo
 * Graph.vue 不应该定义函数，考虑迁移
 */
function handleErrorPanelPointerdown(event: PointerEvent): void {
    // 保存那次点击停在遮罩上，到不了这里；下一次点击收起
    saveNoticeVisible.value = false

    const target = event.target
    const panelEl = errorPanelRef.value?.$el
    if (panelEl instanceof HTMLElement && target instanceof Node && panelEl.contains(target)) {
        return
    }
    useGraphOperation().clearValidationResult()
    graphStore.storageError = null
}

onMounted(async () => {
    // 临时快捷键接线：注册后随组件卸载移除
    window.addEventListener('keydown', handleUndoRedoKeydown)

    // 错误通知外部交互关闭：点击面板外任意处清错，随组件卸载移除
    window.addEventListener('pointerdown', handleErrorPanelPointerdown)

    // 时序编排：全量注册 → 启动全量校验（失败则阻断写入）→ 恢复上次视图根图（无则兜底创建）→ 切换视图
    await useLifecycle().registerAllGraphs()
    useLifecycle().validateRegistryOnStartup()
    const rootId = await useLifecycle().ensureWorkspaceRoot()
    await graphStore.loadGraphToView(rootId)

    // default 工具已由 mediator 初始激活（createMediator 创建即 default 工具），无需手动激活

    // 注册认知工具 handler（deconstruct 作为原型进行测试）
    mediator.register('deconstruct', useDeconstructTool())

    renderer.mount({
        onCanvasClicked(position) {
            mediator.onCanvasClick(position)
        },
        onNodeClicked(nodeId) {
            mediator.onNodeClick(nodeId)
        },
        onEdgeClicked(edgeId) {
            mediator.onEdgeClick(edgeId)
        },
        onRightClick() {
            mediator.onRightClick()
        },
        onNodeDoubleClicked(nodeId: NodeId) {
            // 先工具激活检查
            if (mediator.activeToolId.value !== 'default') return
            // 再清理 + 导航
            mediator.deactivate()
            mediator.onNodeDoubleClick(nodeId)
        },
        onNodeHovered(nodeId: NodeId) {
            mediator.onNodeHover(nodeId)
        },
        onNodeHoverOut(nodeId: NodeId) {
            mediator.onNodeHoverOut(nodeId)
        },
    })

    if (graphStore.graphView) {
        renderer.syncFromGraphData(graphStore.graphView)
    }
})

/**
 * 监听当前 GraphData 的变化，并同步 Cytoscape 渲染元素
 * @remarks
 * Renderer 内部完成 GraphData → CyElements 的用户可见的映射
 */
watch(
    () => graphStore.graphView,
    (newGraph) => {
        if (!newGraph) {
            return
        }

        renderer.syncFromGraphData(newGraph)
    },
)
/**
 * 删除目标高亮：通过 ToolHandler 接口的可选 highlightNode / highlightEdge 统一消费
 * @todo
 * 工具视觉效果需要统一定义与使用
 */
renderer.bindHighlight(() => mediator.activeHandler.value?.highlightNode ?? null, 'delete-target')
renderer.bindHighlight(() => mediator.activeHandler.value?.highlightEdge ?? null, 'delete-target')

/**
 * 消费画布定位请求
 * @remarks
 * 消费后立即清除请求，保证可重复触发定位。
 */
watch(
    () => canvasFocus.pendingCanvasFocusId.value,
    (targetId) => {
        if (!targetId) {
            return
        }

        renderer.centerOnElement(targetId)
        canvasFocus.clearCanvasFocus()
    },
)

/**
 * 消费画布复位请求
 */
watch(
    () => canvasFocus.pendingResetView.value,
    (shouldReset) => {
        if (!shouldReset) {
            return
        }

        renderer.resetView()
        canvasFocus.clearResetView()
    },
)

onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleUndoRedoKeydown)
    window.removeEventListener('pointerdown', handleErrorPanelPointerdown)
    renderer.destroy()
})
</script>

<template>
    <div class="relative h-screen w-screen bg-slate-50" v-on:contextmenu.prevent>
        <!--
            功能：
                Cytoscape 真正挂载的 DOM 容器。

            规则：
                1. ref="cyContainer" 会在 script 中得到这个 DOM。
                2. h-full / w-full 继承父容器尺寸。
                3. 本节点只给 Cytoscape 使用，不放业务逻辑。
        -->
        <div ref="cyContainer" class="h-full w-full" v-bind:class="cursorClasses" v-on:contextmenu.prevent></div>

        <!--
            功能：
                节点浮空窗。

            规则：
                1. DraftNode / 已有节点后续都通过这个组件展示。
                2. 不直接操作 Cytoscape。
        -->
        <GraphNodeWindow v-on:saved="saveNoticeVisible = true" />

        <!--
            功能：
                常驻操作栏。

            规则：
                1. 负责修改 UI Runtime 的用户意图。
                2. 不直接修改 GraphData。
                3. 不直接操作 Cytoscape。
        -->
        <GraphPermanentToolbar />
        <GraphModeSelector />

        <!--
            功能：
                导航卡片。显示当前图谱位置（根图名称 + 子图路径），
                提供根图谱切换 / 新建 / 逐级返回入口。

            规则：
                1. 独立于操作栏与交互模式 UI，只读 graphStore 状态。
                2. 图谱切换经 graphStore.loadGraphToView 唯一入口。
                3. 不直接操作 Cytoscape。
        -->
        <GraphNavigationCard />

        <!--
            功能：
                画布操作错误通知区。浮空窗关闭或打开时均显示错误，统一展示位置。
        -->
        <NotificationPanel ref="errorPanelRef" v-bind:visible="errorPanelVisible" accent="red">
            <p v-if="storageErrorMessage" class="canvas-error-text">{{ storageErrorMessage }}</p>
            <template v-else>
                <p
                    v-for="(issue, index) in canvasErrorIssues"
                    v-bind:key="issue.code + '-' + index"
                    class="canvas-error-text"
                >
                    {{ issue.message }}
                </p>
            </template>
        </NotificationPanel>

        <NotificationPanel v-bind:visible="saveNoticeVisible" accent="blue">
            <span>已保存</span>
        </NotificationPanel>

        <!--
            功能：
                工具通知面板。由活跃 handler 的 notification 字段驱动，
                渲染 handler 自包含的完整消息文本。
        -->
        <NotificationPanel v-bind:visible="activeNotification?.visible ?? false" accent="red">
            <span v-if="activeNotification">{{ activeNotification.message }}</span>
            <template #actions>
                <button
                    type="button"
                    class="btn-secondary delete-cancel-btn"
                    v-on:click.stop="activeNotification?.onCancel()"
                >
                    取消
                </button>
            </template>
        </NotificationPanel>
    </div>
</template>

<style scoped>
.cursor-pointer {
    cursor: pointer;
}

.cursor-crosshair {
    cursor: crosshair;
}

.cursor-cell {
    cursor: cell;
}

.cursor-deconstruct {
    cursor: crosshair;
}

.canvas-error-text {
    color: #dc2626;
    margin: 0;
    text-align: center;
}

.canvas-error-text + .canvas-error-text {
    margin-top: 4px;
}

.delete-cancel-btn {
    padding: 6px 14px;
    border-radius: 6px;
    font-size: 13px;
}
</style>
