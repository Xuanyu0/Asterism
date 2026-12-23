<template>
    <!-- 挂到 body 渲染，逻辑仍属本组件树；left/top 由 popper 注入，实现锚定 -->
    <Teleport to="body">
        <!-- 浮空窗本体 -->
        <!-- 拼接式布局：标题卡片 + 功能面板 -->
        <!-- 只淡入淡出透明度：不做位移/缩放，避免锚定位置在动画期间漂移 -->
        <Transition name="floating-window-fade">
            <div
                v-if="formModel"
                v-bind:ref="registerWindowRoot"
                class="floating-window fixed z-999 flex items-center gap-2"
                v-on:pointerdown.stop
                v-on:contextmenu.prevent="cancel"
            >
                <!-- 锚点指示三角形：尖端朝左指向被操作对象 -->
                <svg
                    viewBox="-2 0 22 20"
                    class="h-4.5 w-5 fill-current stroke-current text-(--card-color)"
                    stroke-width="4"
                >
                    <polygon points="4,10 18,2 18,18" stroke-linejoin="round" />
                </svg>

                <!-- 浮空窗功能标题 -->
                <!-- 橙底白字，圆角 -->
                <div class="flex items-center rounded-2xl bg-(--card-color) px-1 py-3 font-bold text-white shadow-md">
                    <h3 class="text-xs font-semibold tracking-widest text-white [writing-mode:vertical-rl]">
                        {{ formModel.title }}
                    </h3>
                </div>

                <!-- 竖排容器：功能面板 + 撤销提示 -->
                <div class="flex flex-col">
                    <!-- 功能面板：橘色外壳 + 白色输入区 -->
                    <div class="flex flex-col items-start">
                        <!-- 页签：橘色底，与面板同色融合，贴在上缘左侧 -->
                        <!-- 切换功能未实现：当前只承载分区名，点击无行为 -->
                        <div
                            class="relative z-10 -mb-0.5 ml-2 rounded-t-lg bg-(--card-color) px-2 py-0.5 text-xs font-semibold text-white"
                        >
                            标签
                        </div>

                        <!-- 面板外壳：橘色底，内嵌白色圆角输入区 -->
                        <!-- 宽度随内容伸缩，上限保持原来的 w-60 -->
                        <div class="w-fit max-w-60 rounded-lg bg-(--card-color) p-1.5 shadow-md">
                            <div class="relative inline-block">
                                <textarea
                                    ref="labelInputEl"
                                    rows="1"
                                    class="label-input block [field-sizing:content] max-h-24 w-auto max-w-[14.25rem] min-w-[calc(8em+1rem)] resize-none rounded-md bg-white py-1 pr-2 pl-6 text-left text-sm break-words whitespace-pre-wrap text-stone-800 outline-none"
                                    v-bind:value="formModel.label"
                                    v-on:input="formModel.onLabelInput"
                                    v-on:scroll="onLabelScroll"
                                />
                                <!-- 左侧行号：只按实际换行计数，软折行不新增行号 -->
                                <div
                                    class="pointer-events-none absolute inset-y-0 left-0 w-5 overflow-hidden rounded-l-md bg-white select-none"
                                    aria-hidden="true"
                                >
                                    <div
                                        class="relative"
                                        v-bind:style="{ transform: `translateY(-${labelScrollTop}px)` }"
                                    >
                                        <span
                                            v-for="(_, index) in logicalLines"
                                            v-bind:key="index"
                                            class="absolute right-1.25 text-right font-mono text-[12px] leading-5 text-stone-400 tabular-nums"
                                            v-bind:style="{ top: lineTop(index) }"
                                        >
                                            {{ index + 1 }}
                                        </span>
                                    </div>
                                </div>
                                <!-- 隐藏镜像：用与 textarea 相同的排版测量每条实际行的顶部位置 -->
                                <div
                                    ref="labelMirrorEl"
                                    class="label-input pointer-events-none invisible absolute top-0 left-0 w-full py-1 pr-2 pl-6 text-left text-sm break-words whitespace-pre-wrap"
                                    aria-hidden="true"
                                >
                                    <div v-for="(line, index) in mirrorLines" v-bind:key="index" class="mirror-line">
                                        {{ line }}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 帮助：白底黑问号，指针悬停时临时列出快捷键与 KaTeX 公式语法 -->
                    <!-- 浮层不接收指针事件，避免挡住画布的悬停与拖拽 -->
                    <div class="group relative self-start pt-1.5 pl-1">
                        <button
                            type="button"
                            class="flex size-5 items-center justify-center rounded-full bg-white text-xs font-bold text-stone-600 shadow-md outline-none"
                            v-bind:aria-label="'快捷键与公式帮助'"
                        >
                            ?
                        </button>

                        <div
                            class="pointer-events-none absolute top-full left-0 z-20 mt-2 grid w-max grid-cols-[auto_auto] items-baseline gap-x-3 gap-y-1.5 rounded-md bg-white px-2.5 py-2 text-[11px] leading-[1.4] text-stone-600 opacity-0 shadow-md transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100"
                        >
                            <div class="col-span-2 text-xs font-semibold tracking-wide text-stone-400">快捷键</div>
                            <kbd class="font-mono text-stone-700">Enter</kbd>
                            <span class="text-right">保存</span>
                            <span>
                                <kbd class="font-mono text-stone-700">Esc</kbd>
                                <span class="mx-1.5 text-stone-400" aria-hidden="true">|</span>
                                <kbd class="font-mono text-stone-700">右键</kbd>
                            </span>
                            <span class="text-right">取消</span>
                            <kbd class="font-mono text-stone-700">Ctrl+Enter</kbd>
                            <span class="text-right">换行</span>

                            <div class="col-span-2 my-0.5 border-t border-stone-200" aria-hidden="true"></div>

                            <div
                                class="col-span-2 flex items-baseline gap-1 text-xs font-semibold tracking-wide text-stone-400"
                            >
                                <!-- 内容来自本地 renderLabel 对固定 \KaTeX 宏的输出，无外部输入 -->
                                <!-- eslint-disable-next-line vue/no-v-html -->
                                <span class="katex-logo" v-html="katexLogoHtml" aria-hidden="true"></span>
                                <span>公式</span>
                            </div>
                            <span>
                                <kbd class="inline-block w-[7ch] font-mono text-stone-700">$...$</kbd>
                                <span class="mx-1.5 text-stone-400" aria-hidden="true">|</span>
                                <kbd class="font-mono text-stone-700">\(...\)</kbd>
                            </span>
                            <span class="text-right">行内公式</span>
                            <span>
                                <kbd class="inline-block w-[7ch] font-mono text-stone-700">$$...$$</kbd>
                                <span class="mx-1.5 text-stone-400" aria-hidden="true">|</span>
                                <kbd class="font-mono text-stone-700">\[...\]</kbd>
                            </span>
                            <span class="text-right">块级公式</span>
                        </div>
                    </div>
                </div>
            </div>
        </Transition>
    </Teleport>
</template>

<script setup lang="ts">
/**
 * 节点 / 边浮空窗：新建草稿与编辑已有元素共用同一模板。
 */

import { computed, watch, ref, onBeforeUnmount, nextTick } from 'vue'

import { renderLabel } from '@my-project/label-renderer'

import { useToolMediator } from '@/feature-tools/mediator'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { useRenderer } from '@/cytoscape/useRenderer'
import { isEventInModal } from '@/input/utils'

import type { ComponentPublicInstance } from 'vue'
import type { NodeData, EdgeData, KnowledgeNodeData } from '@my-project/graph-engine'

/** KaTeX 官方字标（\KaTeX 宏）的 HTML，用于帮助面板的公式分区标题 */
const katexLogoHtml = renderLabel('$\\KaTeX$').html

const mediator = useToolMediator()
const floatingWindow = useFloatingWindow()
const renderer = useRenderer()

const draftNode = computed(() => mediator.activeHandler.value?.draftNode ?? null)

// 已有元素的数据源：default 工具持有的浮空窗数据
const defaultHandler = mediator.defaultHandler
const floatingData = computed(() => defaultHandler.floatingWindowData ?? null)

// --- 编辑草稿 ---

const editingData = ref<NodeData | EdgeData | null>(null)

watch(floatingData, () => {
    editingData.value = null
    // 目标已换：先前那次提交的闸门不再适用于新窗，否则新窗按 Enter 会被吞
    confirming = false
})

const isEdge = computed(() => {
    const data = floatingData.value
    if (!data) return false
    return 'source' in data && 'target' in data
})

const isKnowledgeNode = computed(() => {
    const data = floatingData.value
    return !!data && !isEdge.value && 'role' in data && data.role === 'knowledge'
})

// --- 统一视图模型 ---

/**
 * 浮空窗表单的完整描述：模板只消费本对象，两分支差异全部折叠进字段。
 */
interface FloatingFormModel {
    title: string
    label: string
    onLabelInput: (event: Event) => void
}

const formModel = computed<FloatingFormModel | null>(() => {
    const draft = draftNode.value
    if (draft) {
        return {
            title: '新建节点',
            label: draft.label,
            onLabelInput: onLabelInput,
        }
    }

    const data = floatingData.value
    if (data) {
        return {
            title: '编辑',
            label: editingData.value?.label ?? data.label ?? '',
            onLabelInput: onLabelInput,
        }
    }

    return null
})

/** 编辑窗开着（非草稿）。遮罩只在这条分支出现。 */
const editingWindowOpen = computed(() => formModel.value !== null && draftNode.value === null)

// --- 字段写入（草稿与编辑共用）---

function onLabelInput(event: Event): void {
    writeLabel((event.target as HTMLTextAreaElement).value)
}

/**
 * 写入标签文本。
 *
 * @remarks
 * 草稿优先：活跃 handler 持有草稿时写草稿，否则写浮空窗的编辑副本。
 */
function writeLabel(text: string): void {
    const active = mediator.activeHandler.value

    if (active?.draftNode) {
        active.updateDraftNode?.({ label: text })
        return
    }

    const data = floatingData.value
    if (!data) return

    editingData.value = { ...(editingData.value ?? data), label: text }
}

// --- 草稿模式（新建节点）---

async function handleConfirmDraftNode(): Promise<void> {
    const active = mediator.activeHandler.value
    if (!active?.draftNode) return

    await active.onConfirmFloatingWindowEdit?.(active.draftNode.label, active.draftNode.summary)
}

function handleCancelDraftNode(): void {
    mediator.activeHandler.value?.onCancelFloatingWindowEdit?.()
}

// --- 编辑模式（已有节点/边） ---

async function handleFloatingConfirm(): Promise<void> {
    if (!editingData.value) {
        // 无任何编辑则关闭浮空窗，不产生无变更的操作记录，也不提示
        floatingWindow.close()
        return
    }

    // 摘要编辑已移除：判定时沿用元素原有摘要，保持数据不变
    const data = floatingData.value
    const label = editingData.value.label ?? ''
    const summary = data && isKnowledgeNode.value ? ((data as KnowledgeNodeData).summary ?? '') : ''

    await mediator.activeHandler.value?.onConfirmFloatingWindowEdit?.(label, summary)
    // 失败时保留 editingData，输入不弹回旧值。成功时 close 已置空 floatingData，watch 随之清掉 editingData。
}

function closeFloatingWindow(): void {
    floatingWindow.close()
}

// --- 确认 / 取消 ---

/** 提交进行中时忽略重复确认与取消，避免一次手势写两次。 */
let confirming = false

async function confirm(): Promise<void> {
    if (confirming || !formModel.value) return

    confirming = true
    try {
        if (draftNode.value) {
            await handleConfirmDraftNode()
            return
        }

        await handleFloatingConfirm()
    } finally {
        confirming = false
    }
}

function cancel(): void {
    if (confirming) return

    if (draftNode.value) {
        handleCancelDraftNode()
        return
    }

    const active = mediator.activeHandler.value
    if (active?.onCancelFloatingWindowEdit) {
        active.onCancelFloatingWindowEdit()
        return
    }

    // 活跃工具未提供取消回调时退回直接关窗，避免浮空窗无法关闭
    closeFloatingWindow()
}

// --- 窗外点击 ---

/**
 * 窗外的左键按下：视为确认保存，并把这次手势原样留给下层。
 *
 * @remarks
 * 用文档捕获阶段监听替代全屏遮罩：不阻断传播，滚轮、悬停、控件点击与画布交互
 * 都与无窗时一致；同一次手势因此可以既保存当前窗、又响应被点的控件或元素。
 */
function onOutsidePointerDown(event: PointerEvent): void {
    // 模态对话框打开时，窗外按下不触发保存
    if (isEventInModal(event)) return
    if (isInsideWindow(event.target)) return

    // 右键走 contextmenu 取消，不能当成保存
    if (event.button !== 0) return

    void confirm()
}

/** 窗外的右键：取消编辑。 */
function onOutsideContextmenu(event: MouseEvent): void {
    // 模态对话框打开时，窗外右键不触发取消，也不拦事件
    if (isEventInModal(event)) return
    if (isInsideWindow(event.target)) return

    event.preventDefault()
    event.stopPropagation()
    cancel()
}

/**
 * 事件目标是否落在浮空窗内。
 *
 * @param target - 事件目标
 */
function isInsideWindow(target: EventTarget | null): boolean {
    return target instanceof Node && (windowRootEl.value?.contains(target) ?? false)
}

// --- 键盘 ---

const labelInputEl = ref<HTMLTextAreaElement | null>(null)
const labelMirrorEl = ref<HTMLDivElement | null>(null)
const labelScrollTop = ref(0)
const lineTops = ref<number[]>([])
let labelResizeObserver: ResizeObserver | null = null

/** 按实际换行符切分逻辑行；软折行不会增加行数。 */
const logicalLines = computed(() => (formModel.value?.label ?? '').split('\n'))

/** 隐藏镜像行；空行用零宽字符占位以保留行高。 */
const mirrorLines = computed(() => logicalLines.value.map((line) => (line === '' ? '\u200b' : line)))

/**
 * 窗开着时的确认/取消键。捕获阶段拦截，避免导航卡片的文档级 Esc 再关侧栏。
 */
function onWindowKeydown(event: KeyboardEvent): void {
    // 模态对话框打开时让出键盘：Esc / Enter 由对话框自身处理，不确认也不取消
    if (isEventInModal(event)) return

    // 输入法选字中的 Enter 是选定候选，不是确认
    if (event.isComposing) return

    if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
        return
    }

    if (event.key !== 'Enter' || event.repeat) return

    const target = event.target
    if (target instanceof HTMLTextAreaElement && windowRootEl.value?.contains(target)) {
        if (event.ctrlKey) {
            event.preventDefault()
            event.stopPropagation()
            insertNewline(target)
        } else {
            event.preventDefault()
            event.stopPropagation()
            void confirm()
        }
        return
    }

    // 搜索框、改名框等窗外的输入字段不抢 Enter
    if (isForeignField(target)) return

    event.preventDefault()
    event.stopPropagation()
    void confirm()
}

/**
 * 在当前光标处插入硬换行。
 *
 * @param textarea - 触发本次插入的输入框，用于定位光标与写回文本
 */
function insertNewline(textarea: HTMLTextAreaElement): void {
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const next = textarea.value.slice(0, start) + '\n' + textarea.value.slice(end)

    writeLabel(next)

    void nextTick(() => {
        textarea.setSelectionRange(start + 1, start + 1)
    })
}

function isForeignField(target: EventTarget | null): boolean {
    if (
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLTextAreaElement) &&
        !(target instanceof HTMLSelectElement)
    ) {
        return false
    }

    return !windowRootEl.value?.contains(target)
}

/** 行号随输入框滚动同步。 */
function onLabelScroll(event: Event): void {
    labelScrollTop.value = (event.target as HTMLTextAreaElement).scrollTop
}

/** 把测量到的逻辑行顶部偏移转成行号的内联 top。 */
function lineTop(index: number): string {
    return `${lineTops.value[index] ?? 0}px`
}

/** 用隐藏镜像测量每个逻辑行首行的顶部位置。 */
function measureLineTops(): void {
    const input = labelInputEl.value
    const mirror = labelMirrorEl.value
    if (!input || !mirror) return

    mirror.style.width = `${input.clientWidth}px`
    const mirrorTop = mirror.getBoundingClientRect().top
    const lines = mirror.querySelectorAll<HTMLElement>('.mirror-line')
    lineTops.value = Array.from(lines, (line) => line.getBoundingClientRect().top - mirrorTop)
}

function observeLabelInput(input: HTMLTextAreaElement | null): void {
    labelResizeObserver?.disconnect()
    labelResizeObserver = null
    if (!input || typeof ResizeObserver === 'undefined') return

    labelResizeObserver = new ResizeObserver(() => {
        void nextTick(measureLineTops)
    })
    labelResizeObserver.observe(input)
    void nextTick(measureLineTops)
}

const windowOpen = computed(() => formModel.value !== null)

// immediate：单例里的窗在组件重挂载时已经开着，不能等下一次开关才绑键
watch(
    windowOpen,
    (open) => {
        if (open) {
            document.addEventListener('keydown', onWindowKeydown, true)
            return
        }

        document.removeEventListener('keydown', onWindowKeydown, true)
    },
    { immediate: true },
)

watch(labelInputEl, observeLabelInput, { flush: 'post' })

// 标签内容变化或窗口打开后重新测量逻辑行位置；字体/宽度变化由 ResizeObserver 兜底
watch(
    [windowOpen, () => formModel.value?.label],
    async () => {
        await nextTick()
        measureLineTops()
        if (labelInputEl.value) labelScrollTop.value = labelInputEl.value.scrollTop
    },
    { flush: 'post', immediate: true },
)

// 编辑窗的"点窗外保存 / 右键取消"：捕获阶段监听，取代全屏遮罩
watch(
    editingWindowOpen,
    (open) => {
        if (open) {
            document.addEventListener('pointerdown', onOutsidePointerDown, true)
            document.addEventListener('contextmenu', onOutsideContextmenu, true)
            return
        }

        removeOutsideListeners()
    },
    { immediate: true },
)

// ── 浮空窗 锚定（popper） ──

/**
 * 当前锚定句柄（单实例）。
 *
 * @remarks
 * 重建（目标切换）与组件卸载前必须先 destroy，否则 Cytoscape 事件监听泄漏。
 */
let popperHandle: { update(): void; destroy(): void } | null = null

/**
 * 当前浮空窗根元素。
 *
 * @remarks
 * 草稿窗与编辑窗互斥显示，共用一个锚定根；v-if 切换时经 ref 回调更新。
 */
const windowRootEl = ref<HTMLElement | null>(null)

/** 浮空窗的两个锚定目标 id */
const anchorTargetId = computed<string | null>(() => {
    if (draftNode.value) {
        return draftNode.value.nodeId ?? null
    }
    if (floatingData.value) {
        return floatingData.value.id
    }
    return null
})

// 打开或切换锚定目标时聚焦标签框，Enter 立刻可用
watch(
    anchorTargetId,
    (targetId) => {
        if (!targetId) return

        labelInputEl.value?.focus()
    },
    { flush: 'post', immediate: true },
)

// 目标 id 或根元素变化即重建锚定；flush: 'post' 等 v-if 窗口渲染完成后根元素 ref 就位
// 同时依赖 windowRootEl：组件重挂载时单例状态存活而根元素 ref 重建，
// 只 watch 目标 id 的话，immediate 触发时根元素未就位，会漏建锚定
watch(
    [anchorTargetId, windowRootEl],
    ([targetId]) => {
        if (popperHandle) {
            popperHandle.destroy()
            popperHandle = null
        }

        if (!targetId || !windowRootEl.value) return

        popperHandle = renderer.attachPopper(targetId, windowRootEl.value)
    },
    { flush: 'post', immediate: true },
)

onBeforeUnmount(() => {
    document.removeEventListener('keydown', onWindowKeydown, true)
    removeOutsideListeners()
    labelResizeObserver?.disconnect()
    labelResizeObserver = null
    popperHandle?.destroy()
    popperHandle = null
})

/** 移除编辑窗的窗外事件监听（关窗与卸载两条路径共用）。 */
function removeOutsideListeners(): void {
    document.removeEventListener('pointerdown', onOutsidePointerDown, true)
    document.removeEventListener('contextmenu', onOutsideContextmenu, true)
}

/**
 * 浮空窗根元素注册回调：捕获锚定根。
 *
 * @param el - ref 回调参数；根元素是原生 div，卸载时为 null
 */
function registerWindowRoot(el: Element | ComponentPublicInstance | null): void {
    const htmlEl = el instanceof HTMLElement ? el : null
    windowRootEl.value = htmlEl
}
</script>

<style scoped>
/* 托盘背景 / 标题卡背景 / 锚点圆点共用一处定义 */
.floating-window {
    --card-color: #ffb578;
}

/* 开关淡入淡出：只动 opacity，120ms；离场期间不接收指针事件，避免"残影挡住画布" */
.floating-window-fade-enter-active,
.floating-window-fade-leave-active {
    transition: opacity 100ms ease-out;
}

.floating-window-fade-enter-from,
.floating-window-fade-leave-to {
    opacity: 0;
}

.floating-window-fade-leave-active {
    pointer-events: none;
}

/* 标签输入字体：中英文统一使用项目自带的思源黑体 */
.label-input {
    font-family: 'Source Han Sans SC VF', 'Noto Sans SC', 'Microsoft YaHei', monospace;
}

/* KaTeX 官方字标：贴合帮助标题的字号与行高，避免默认 1.21em 撑高分区标题 */
.katex-logo :deep(.katex) {
    font-size: 1em;
    line-height: 1;
}

/* 尊重系统"减少动态效果"设置：关掉过渡，不影响按键节奏 */
@media (prefers-reduced-motion: reduce) {
    .floating-window-fade-enter-active,
    .floating-window-fade-leave-active {
        transition: none;
    }
}
</style>
