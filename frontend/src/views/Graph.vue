<script lang="ts" setup>
/**
 * Graph 页面的装配层：把渲染层、工具层、Runtime 用例层与视图组件接线成一个可用的图页面。
 *
 * @remarks
 * 1. 启动时序：注册全量图 → 启动校验 → 恢复上次视图根图（无则兜底创建）→ 载入视图 → 挂载 renderer
 * 2. 渲染同步：订阅 `graphStore.graphView`，引用替换即经 `syncFromGraphData` 重绘
 * 3. 事件路由：`renderer.mount` 注入的 CyInteractionHandlers 全量转发给 mediator
 * 4. 手势与视觉：左键框选的开关取决于工具能力；工具的视觉 class 由工具自己经 renderer 的元素 class 表推送，装配层不持有 class 名
 * 5. 视口请求：消费 useCanvasFocus 的定位 / 复位请求（消费即清除，保证可重复触发）
 * 6. 全局快捷键：撤销 / 重做 / Space·Enter 确认选中 / Esc 清空选中；window 级监听，控件（输入框、按钮）内的按键不上抛
 * 7. 提示与错误：业务校验错误与存储错误合并到同一面板，点击面板外关闭
 * 8. 输入层：捕获者挂载在画布容器上，滚轮经全局绑定表调到相机能力；卸载时先解绑捕获者再销毁渲染器
 * 9. 绑定反馈：分派器执行后给出的瞬时反馈落在单槽，指针旁显示约 1 秒后淡出
 */

import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'

import type { ComponentPublicInstance } from 'vue'
import type { NodeId } from '@my-project/graph-engine'

import { useGraphStore } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { DATA_INTEGRITY_PREFIX } from '@/graph/utils/data_integrity_reporter'

import { useRenderer } from '@/cytoscape/useRenderer.ts'
import { useCanvasFocus } from '@/composables/useCanvasFocus'

import { useToolMediator } from '@/feature-tools/mediator'
import { useDeconstructTool } from '@/feature-tools/cognition/deconstruct'
import { createViewport } from '@/feature-tools/capabilities/viewport'
import { createGlobalBindingsOfCanvas } from '@/feature-tools/global_bindings_of_canvas'
import { attachFlashFeedback, detachFlashFeedback } from '@/feature-tools/ui-feedback/flash_feedback'

import { attachEventCapturer } from '@/input/event_capturer'
import { createDispatcher } from '@/input/binding_dispatcher'

import type { CapturerHandle } from '@/input/event_capturer'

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

/** 输入分派器：激活绑定由 mediator 给出，拒绝走开发者通道 */
const dispatcher = createDispatcher({
    activeBindings: () => mediator.activeBindings(),
    reportRejection: reportInputRejection,
})

/** 输入分派中处理函数抛出或拒绝：开发者通道，避免静默丢失 */
function reportInputRejection(reason: unknown): void {
    console.error(`${DATA_INTEGRITY_PREFIX} [INPUT_REJECTED] 输入绑定的处理函数抛出了未捕获异常：`, reason)
}

/** 输入捕获者句柄：onMounted 挂载，onBeforeUnmount 解绑 */
let capturer: CapturerHandle | null = null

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
 * 画布级快捷键分派：控件（输入框、按钮）内的按键归控件所有，不上抛到画布。
 *
 * @remarks
 * 一个键位一个 handler，命中返回 true 即终止后续分派。
 */
async function handleCanvasKeydown(event: KeyboardEvent): Promise<void> {
    if (isControlTarget(event.target)) return

    if (await handleUndoRedoKeydown(event)) return
    if (await handleRedoKeydown(event)) return
    if (handleConfirmKeydown(event)) return
    if (handleAltKeydown(event)) return
    if (handleEscapeKeydown(event)) return
}

/** Ctrl+Z 按下后调用撤销方法 */
async function handleUndoRedoKeydown(event: KeyboardEvent): Promise<boolean> {
    if (!event.ctrlKey || event.key.toLowerCase() !== 'z') return false

    event.preventDefault()
    await useGraphOperation().undo()
    return true
}

/** Ctrl+Y 按下后调用重做方法 */
async function handleRedoKeydown(event: KeyboardEvent): Promise<boolean> {
    if (!event.ctrlKey || event.key.toLowerCase() !== 'y') return false

    event.preventDefault()
    await useGraphOperation().redo()
    return true
}

/**
 * Space / Enter 提交当前多选下的选中集。
 *
 * @remarks
 * 忽略长按产生的重复按键：一次按下只确认一轮。
 */
function handleConfirmKeydown(event: KeyboardEvent): boolean {
    if (event.repeat) return false
    if (event.key !== ' ' && event.key !== 'Enter') return false

    event.preventDefault()
    mediator.onConfirmSelection()
    return true
}

/**
 * Alt 按下后阻止原生浏览器把 Alt 解释为菜单聚焦。
 *
 * @remarks
 * Alt 只是修饰键（与左键同用），按下本身不产生任何语义。
 */
function handleAltKeydown(event: KeyboardEvent): boolean {
    if (event.key !== 'Alt' || event.repeat) return false

    event.preventDefault()
    return true
}

/** Esc 按下后清空多选功能中的画布选中。 */
function handleEscapeKeydown(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape') return false

    mediator.onClearSelection()
    return true
}

/**
 * 键盘事件目标是否归 DOM 控件所有。
 *
 * @remarks
 * 输入框接管文本编辑键；`button` / `[role="button"]` 接管 Space 与 Enter 的激活语义。
 * 判祖先而非仅判目标本身：button 内的 span 等子元素同样归该按钮所有。
 */
function isControlTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false

    return target.closest('input, textarea, button, [role="button"]') !== null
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
    window.addEventListener('keydown', handleCanvasKeydown)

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
        onNodeDoubleClicked(nodeId: NodeId, modifiers) {
            // 先工具激活检查
            if (mediator.activeToolId.value !== 'default') return
            // 再清理 + 导航
            mediator.deactivate()
            mediator.onNodeDoubleClick(nodeId, modifiers)
        },
        onNodeHovered(nodeId: NodeId) {
            mediator.onNodeHover(nodeId)
        },
        onNodeHoverOut(nodeId: NodeId) {
            mediator.onNodeHoverOut(nodeId)
        },
    })

    // 平移，缩放能力对接实际 renderer
    const viewport = createViewport({
        getZoom: () => renderer.getZoom(),
        panBy: (delta) => renderer.panBy(delta),
        zoomTo: (level, anchor) => renderer.zoomTo(level, anchor),
    })

    // 全局表一次性绑定：重挂载（HMR / 路由重建）沿用已注入的那张，不二次注入
    if (!mediator.hasGlobalBindings()) {
        mediator.setGlobalBindings(createGlobalBindingsOfCanvas({ viewport }))
    }

    // 挂载事件捕获
    attachFlashFeedback()

    const container = cyContainer.value
    if (container === null) {
        reportInputRejection(new Error('画布容器缺失：输入捕获者未挂载'))
    } else {
        capturer = attachEventCapturer({
            container,
            resolveHit: (position) => renderer.resolveHit(position),
            dispatch: (event) => dispatcher.dispatch(event),
        })
    }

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
 * 监听当前 GraphData 的切换，切图后清空工具选中集。
 *
 * @remarks
 * 这段代码由多选功能开发引入
 * @todo
 * 考虑后续寻找更好的架构承接点
 */
watch(
    () => graphStore.graphView?.id ?? null,
    (newGraphId) => {
        if (newGraphId === null) {
            return
        }

        /** 旧工具持有上一张图的节点 ID，切图后其选中集不再指向当前图。 */
        mediator.deactivate()
    },
)

// --- 画布手势绑定 ---

/**
 * 左键框选：是否接管左键由激活工具自报，框选结果直接转发给 mediator。
 * @remarks
 * 中键平移不在此登记——它是常驻的相机通道。
 */
renderer.bindBoxSelection(
    () => mediator.activeHandler.value?.multiSelection?.isBoxSelectionEnabled === true,
    (nodeIds, modifiers) => mediator.onBoxSelectionEnded(nodeIds, modifiers),
)

// --- 视口请求 ---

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
    window.removeEventListener('keydown', handleCanvasKeydown)
    window.removeEventListener('pointerdown', handleErrorPanelPointerdown)
    detachFlashFeedback()
    capturer?.detach()
    capturer = null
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
            工具通知面板。
            由活跃 handler 的 notification 字段驱动，
            渲染 handler 自包含的完整消息文本。
        -->
        <NotificationPanel v-bind:visible="activeNotification?.visible ?? false" accent="red">
            <span v-if="activeNotification">{{ activeNotification.message }}</span>
            <span v-if="activeNotification?.hint" class="ml-2 text-[10px] leading-none text-stone-400">
                <kbd
                    class="rounded border border-stone-200 bg-stone-50 px-0.5 py-0.5 font-mono text-[10px] text-stone-500"
                >
                    {{ activeNotification.hint }}
                </kbd>
            </span>
            <template #actions>
                <button
                    v-if="activeNotification?.confirmable"
                    type="button"
                    class="btn-secondary delete-cancel-btn"
                    v-on:click.stop="mediator.onConfirmSelection()"
                >
                    确认
                </button>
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
