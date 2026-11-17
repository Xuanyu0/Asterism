<script lang="ts" setup>
/**
 * Graph 页面的装配层：把渲染层、工具层、Runtime 用例层与视图组件接线成一个可用的图页面。
 *
 * @remarks
 * 1. 启动时序：注册全量图 → 启动校验 → 恢复上次视图根图（无则兜底创建）→ 载入视图 → 挂载 renderer
 * 2. 渲染同步：订阅 `graphStore.graphView`，引用替换即经 `syncFromGraphData` 重绘
 * 3. 输入路由：激活绑定表（全局表 + 当前子工具组）由 `mediator.activeBindings()` 提供，捕获者经分派器按绑定投递，装配层不再转发 Cy 语义事件
 * 4. 视觉：工具的视觉 class 由工具自己经 renderer 的元素 class 表推送，装配层不持有 class 名
 * 5. 视口请求：消费 useCanvasFocus 的定位 / 复位请求（消费即清除，保证可重复触发）
 * 6. 全局快捷键与右键：撤销 / 重做 / Space·Enter 确认选中 / Esc 清空选中 / 右键退出工具，统一登记在全局绑定表，由输入捕获者投递；控件（输入框、按钮）内的按键不上抛
 * 7. 提示与错误：业务校验错误与存储错误合并到同一面板，点击面板外关闭
 * 8. 输入层：画布容器交给输入接线，相机能力与全局表由它在内部创建；中键与滚轮经全局表调到相机能力，平移的跟手来自捕获者的无条件移动出口；卸载时先解绑捕获者再销毁渲染器
 * 9. 绑定反馈：分派器执行后给出的瞬时反馈落在单槽，指针旁显示约 1 秒后淡出
 */

import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'

import { useRenderer } from '@/cytoscape/useRenderer.ts'
import { useCanvasFocus } from '@/composables/useCanvasFocus'

import { useToolMediator } from '@/feature-tools/mediator'
import { toolConfigs } from '@/feature-tools/tools/config'
import { createGlobalBindingsOfCanvas } from '@/feature-tools/global_bindings_of_canvas'

import { useCanvasViewport } from './global-capabilities/useCanvasViewport'
import { useInputWiring } from './input_wiring'

import GraphNodeWindow from '@/components/GraphFloatingWindow.vue'
import NotificationPanel from '@/components/NotificationPanel.vue'
import GraphPermanentToolbar from '@/components/GraphPermanentToolbar.vue'
import GraphNavigationCard from '@/components/GraphNavigationCard.vue'

const cyContainer = ref<HTMLDivElement | null>(null)

const graphStore = useGraphStore()
const renderer = useRenderer(cyContainer)
const canvasFocus = useCanvasFocus()
const mediator = useToolMediator()

/** 相机能力：应用级单例，与全局绑定表共用同一份会话状态 */
const viewport = useCanvasViewport()

/** 输入通路：容器由视图提供，相机跟手经移动出口注入，坐标换算取渲染层原语 */
const inputWiring = useInputWiring({
    container: () => cyContainer.value,
    onPointerMove: (position) => viewport.followPan(position),
    toModelPosition: (position) => renderer.toModelPosition(position),
})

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

/**
 * 错误通知面板关闭：清空校验结果与存储错误。
 * @remarks
 * 面板只负责发出关闭信号，清理属装配层的决策。
 */
function closeErrorPanel(): void {
    useGraphOperation().clearValidationResult()
    graphStore.storageError = null
}

onMounted(async () => {
    // 时序编排：全量注册 → 启动全量校验（失败则阻断写入）→ 恢复上次视图根图（无则兜底创建）→ 切换视图
    await useLifecycle().registerAllGraphs()
    useLifecycle().validateRegistryOnStartup()
    const rootId = await useLifecycle().ensureWorkspaceRoot()
    await graphStore.loadGraphToView(rootId)

    // default 工具已由 mediator 初始激活（createMediator 创建即 default 工具），无需手动激活

    // 一次性注册全部工具（常驻工具栏 + 认知）；默认工具由中介者构造期注册
    mediator.registerAll(toolConfigs)

    // 全局表只注入一次：重挂载（HMR / 路由重建）沿用已注入的那张
    if (!mediator.hasGlobalBindings()) {
        mediator.setGlobalBindings(createGlobalBindingsOfCanvas({ viewport }))
    }

    // 全部工具与全局表都已就位：一次性做全量冲突校验，重叠即抛错，不静默
    mediator.assertBindingConflicts()

    renderer.mount()

    // 挂载输入通路：捕获者 + 绑定反馈
    inputWiring.mount()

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
    inputWiring.dispose()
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
        <NotificationPanel
            v-bind:visible="errorPanelVisible"
            v-bind:close-on-outside-click="true"
            accent="red"
            v-on:close="closeErrorPanel"
        >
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

        <NotificationPanel
            v-bind:visible="saveNoticeVisible"
            v-bind:close-on-outside-click="true"
            accent="blue"
            v-on:close="saveNoticeVisible = false"
        >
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
