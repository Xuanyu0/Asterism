<script lang="ts" setup>
/**
 * Graph 页面的装配层：把渲染层、工具层、Runtime 用例层与视图组件接线成一个可用的图页面。
 *
 * @remarks
 * 1. 启动时序：先注册全量图并启动校验，再恢复上次视图根图（无则兜底创建）并载入视图，最后挂载 renderer。
 * 2. 渲染同步：图数据变化接线由工具层负责（订阅引用替换，先声明尺寸过渡再投影），本页挂载后附加、卸载前释放。
 * 3. 输入路由：捕获者经分派器按绑定投递，装配层不再转发 Cy 语义事件。
 * 4. 视觉：工具的视觉由工具自己经效果族声明推送，装配层只负责画布级定位提示。
 * 5. 视口请求：消费 useCanvasFocus 的定位 / 复位请求（消费即清除，保证可重复触发）。
 * 6. 全局快捷键与右键：撤销 / 重做 / 右键退出工具，
 *    统一登记在全局绑定表，由输入捕获者投递；控件（输入框、按钮）内的按键不上抛。
 * 7. 提示与错误：业务校验错误与存储错误合并到同一面板，点击面板外关闭。
 * 8. 输入层：画布容器交给输入接线挂载捕获者；相机能力与全局绑定表由装配层创建并注入；
 *    中键与滚轮经全局表调到相机能力，平移的跟手来自捕获者的无条件移动出口；卸载时先解绑捕获者再销毁渲染器。
 * 9. 反馈：调用方经共享反馈入口在指针旁显示并淡出；输入接线在挂载时重置、卸载时释放共享实例。
 */

import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useLifecycle } from '@/graph/use-case/useLifecycle'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { loadRenderHintDismissed, saveRenderHintDismissed } from '@/persistence'

import { useRenderer } from '@/cytoscape/useRenderer.ts'
import { useCanvasFocus } from '@/composables/useCanvasFocus'
import { useFloatingWindow } from '@/composables/useFloatingWindow'

import { declareFocusStyle } from '@/feature-tools/capabilities/visual-effect/declare_styles'
import { attachGraphViewProjection, releaseGraphViewProjection } from '@/feature-tools/graph_view_projection'
import { useToolMediator } from '@/feature-tools/mediator'
import { toolConfigs } from '@/feature-tools/tools/config'
import { createGlobalBindingsOfCanvas } from '@/feature-tools/global_bindings_of_canvas'
import Toolbar from '@/feature-tools/ui/toolbar/Toolbar.vue'

import { useCanvasViewport } from './global-capabilities/viewport'
import { detectRenderHardware } from './env_detect/render_hardware'
import { useInputWiring } from './input_wiring'

import GraphNodeWindow from '@/components/GraphFloatingWindow.vue'
import NotificationPanel from '@/components/NotificationPanel.vue'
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
    // 平移期间没有命中消费者：跳过命中测试，省掉每帧数百次元素查询
    shouldResolveHit: () => !viewport.isPanning(),
})

/** 画布光标样式：取当前激活工具的 cursorClass。 */
const cursorClasses = computed(() => {
    const toolCursor = mediator.activeHandler.value?.cursorClass
    if (toolCursor) {
        return { [toolCursor]: true }
    }
    return {}
})

/**
 * 画布级操作的 error 校验问题（只取 severity 为 error 的 issues）。
 *
 * @remarks
 * 画布操作（Cognition / Arrangement）的错误在此显示。
 *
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
 * 存储错误信息。
 *
 * @remarks
 * 存储错误优先于业务校验错误：有存储错误时错误面板只显示它，不显示业务校验问题。
 *
 * @todo
 * 这里的错误信息的处理也要被统一
 */
const storageErrorMessage = computed(() => graphStore.storageError?.message ?? null)

/**
 * 错误面板显隐
 *
 * @todo
 * 这里可以考虑统一其他类型面板的消息并改名
 */
const errorPanelVisible = computed(() => storageErrorMessage.value !== null || canvasErrorIssues.value.length > 0)

/**
 * 渲染硬件提示：启动时检测一次实际承担合成的 GPU。
 *
 * @remarks
 * 非独显（非 NVIDIA / AMD）合成高分辨率画面时，拖拽容易掉帧。
 * 移动端不提示。提示只在启动时判断一次；用户可忽略本次，或选择不再显示（持久化到 UI 状态）。
 */
const renderHintVisible = ref(detectRenderHardware().shouldWarn && !loadRenderHintDismissed())

function dismissRenderHint(): void {
    renderHintVisible.value = false
}

function neverShowRenderHint(): void {
    saveRenderHintDismissed(true)
    renderHintVisible.value = false
}

const activeNotification = computed(() => mediator.activeHandler.value?.notification ?? null)

/**
 * 关闭错误通知面板：清空校验结果与存储错误。
 */
function closeErrorPanel(): void {
    useGraphOperation().clearValidationResult()
    graphStore.storageError = null
}

/** 启动序列代次；每次 onMounted / onBeforeUnmount 递增，旧代次不再挂载。 */
let mountGeneration = 0

onMounted(async () => {
    const generation = ++mountGeneration
    const isCurrentMount = (): boolean => generation === mountGeneration

    // 时序编排：先全量注册，再启动全量校验（失败则阻断写入），然后恢复上次视图根图（无则兜底创建）并切换视图
    await useLifecycle().registerAllGraphs()
    if (!isCurrentMount()) return

    useLifecycle().validateRegistryOnStartup()
    const rootId = await useLifecycle().ensureWorkspaceRoot()
    if (!isCurrentMount()) return

    await graphStore.loadGraphToView(rootId)
    if (!isCurrentMount()) return

    // default 工具已由 mediator 初始激活（createMediator 创建即 default 工具），无需手动激活

    // 一次性注册全部工具（常驻工具栏 + 认知）；默认工具由中介者构造期注册
    mediator.registerAll(toolConfigs)

    // 全局表只注入一次：重挂载（HMR / 路由重建）时 mediator 忽略后到者
    mediator.setGlobalBindings(createGlobalBindingsOfCanvas({ viewport }))

    // 全部工具与全局表都已就位：一次性做全量冲突校验，重叠即抛错，不静默
    mediator.assertBindingConflicts()

    renderer.mount()

    // 挂载输入通路：捕获者 + 共享反馈生命周期
    inputWiring.mount()

    // 附加图数据投影：立即投影当前图，之后跟随引用替换
    attachGraphViewProjection()
})

/**
 * 切图或注册表外部替换后停用当前工具并关闭浮空窗，放弃旧图未提交的编辑、草稿与预览。
 *
 * @remarks
 * 同 ID 导入不改变 graphView.id，故同时监听 graphRegistryRevision；
 * 普通提交不递增该修订号，不会误触发。图被清空时只关闭浮空窗。
 *
 * @todo
 * 考虑后续寻找更好的架构承接点
 */
watch(
    [() => graphStore.graphView?.id ?? null, () => graphStore.graphRegistryRevision],
    ([newGraphId]) => {
        if (newGraphId === null) {
            // 图被清空：关闭浮空窗，放弃旧图未提交的编辑
            useFloatingWindow().close()
            return
        }

        // 旧工具持有上一张图的节点 ID / 旧修订数据；停用同时会关闭浮空窗
        mediator.deactivate()
    },
    { flush: 'sync' },
)

// --- 视口请求 ---

/** 定位提示的声明 owner 与持续时间。 */
const CANVAS_FOCUS_OWNER = 'canvas-focus'
const CANVAS_FOCUS_HOLD_MS = 1200

/** 清掉定位提示的定时器与声明。 */
let canvasFocusClearTimer: ReturnType<typeof setTimeout> | null = null

function clearFocusLocate(): void {
    if (canvasFocusClearTimer !== null) {
        clearTimeout(canvasFocusClearTimer)
        canvasFocusClearTimer = null
    }
    declareFocusStyle(CANVAS_FOCUS_OWNER, [], 'locate-node')
}

/** 按目标在节点还是边上声明定位提示，1.2s 后撤销。 */
function declareFocusLocate(targetId: string): void {
    clearFocusLocate()

    const graph = graphStore.graphView
    const variant = graph?.edges.some((edge) => edge.id === targetId) ? 'locate-edge' : 'locate-node'

    declareFocusStyle(CANVAS_FOCUS_OWNER, [targetId], variant, { motion: false })
    canvasFocusClearTimer = setTimeout(() => {
        declareFocusStyle(CANVAS_FOCUS_OWNER, [], variant)
        canvasFocusClearTimer = null
    }, CANVAS_FOCUS_HOLD_MS)
}

/**
 * 消费画布定位请求：定位后立即清除，保证可重复触发。
 */
watch(
    () => canvasFocus.pendingCanvasFocusId.value,
    (targetId) => {
        if (!targetId) {
            return
        }

        renderer.centerOnElement(targetId)
        declareFocusLocate(targetId)
        canvasFocus.clearCanvasFocus()
    },
)

/**
 * 消费画布复位请求：复位后清除，保证可重复触发。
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
    mountGeneration += 1

    clearFocusLocate()
    inputWiring.dispose()
    releaseGraphViewProjection()
    renderer.destroy()
})
</script>

<template>
    <div class="relative h-screen w-screen bg-slate-50" v-on:contextmenu.prevent>
        <!-- Cytoscape 的挂载容器：只承载画布，不放业务内容 -->
        <div ref="cyContainer" class="h-full w-full" v-bind:class="cursorClasses" v-on:contextmenu.prevent></div>

        <!-- 节点 / 边浮空窗：新建草稿与已有元素都经它展示 -->
        <GraphNodeWindow />

        <!-- 常驻操作栏：承接用户激活工具的意图 -->
        <Toolbar />

        <!--
            导航卡片：显示当前图谱位置（根图名称 + 子图路径），
            提供根图谱切换 / 新建 / 逐级返回入口。
            独立于操作栏与交互模式 UI。
        -->
        <GraphNavigationCard />

        <!-- 画布操作错误通知区：浮空窗关闭或打开时均显示错误，统一展示位置。 -->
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

        <!--
            渲染硬件提示：非独显合成时提醒用户。
            「忽略」仅关本次，「不再显示」持久化到 UI 状态。
            不给跳转链接，避免耦合具体平台设置。
        -->
        <NotificationPanel v-bind:visible="renderHintVisible" accent="blue">
            <div class="render-hint">
                <p class="render-hint-text">注意：当前画布可能由非独显进行渲染，可能导致高分辨率下掉帧的现象。</p>
                <p class="render-hint-text">若你的设备拥有独立显卡，请为浏览器配置高性能方案。</p>
                <div class="render-hint-actions">
                    <button type="button" class="render-hint-button" v-on:click="dismissRenderHint">忽略</button>
                    <button type="button" class="render-hint-button" v-on:click="neverShowRenderHint">不再显示</button>
                </div>
            </div>
        </NotificationPanel>

        <!--
            工具通知面板：由活跃 handler 的 notification 字段驱动，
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
            <template v-slot:actions>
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

.render-hint {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.render-hint-text {
    margin: 0;
    color: #334155;
    font-size: 13px;
    line-height: 1.5;
}

.render-hint-actions {
    display: flex;
    gap: 8px;
    margin-top: 2px;
}

.render-hint-button {
    padding: 4px 14px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    background: #fff;
    color: #334155;
    font-size: 13px;
    line-height: 1.4;
    cursor: pointer;
}

.render-hint-button:hover {
    background: #f1f5f9;
}
</style>
