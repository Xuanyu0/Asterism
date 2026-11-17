<template>
    <!-- 挂 body，逻辑仍组件树；popper 注入 left/top 实现锚定到目标 -->
    <Teleport to="body">
        <!-- 浮空窗外围遮罩 -->
        <!-- Teleport 更晚绘制所以盖住工具栏与画布。不用拦 Cytoscape mousedown -->
        <div
            v-if="editingWindowOpen"
            class="fixed inset-0 z-999"
            v-on:pointerdown="onScrimPointerDown"
            v-on:contextmenu.prevent="cancel"
        />

        <!-- 浮空窗本体 -->
        <!-- 拼接式布局：标题卡片 + 功能面板；草稿模式另有双圆钮 -->
        <div
            v-if="formModel"
            v-bind:ref="registerWindowRoot"
            class="floating-window fixed z-999 flex items-center gap-2"
            v-on:pointerdown.stop
            v-on:contextmenu.prevent="cancel"
        >
            <!-- 锚点指示三角形 -->
            <!-- 圆角正三角尖端朝左指向被操作对象，SVG polygon + stroke-linejoin round 实现圆角 -->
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
                <h3 class="text-base font-semibold tracking-widest text-white [writing-mode:vertical-rl]">
                    {{ formModel.title }}
                </h3>
            </div>

            <!-- 辅助额外显示快捷键提示信息 -->
            <div class="flex flex-col">
                <!-- 功能面板 -->
                <!-- 元素标签 + 元素摘要 -->
                <!-- 白色内容卡内嵌其上。托盘为文档流元素，flex items-center 自动对齐其中心 -->
                <div class="rounded-2xl bg-(--card-color) p-1 pt-1 shadow-md">
                    <!-- 标签输入区域 -->
                    <div class="flex items-center gap-1 px-2 pb-1">
                        <label class="text-sm font-semibold text-white">标签：</label>
                        <input
                            ref="labelInputEl"
                            class="flex-1 rounded-md px-2 py-0.5 text-center text-sm text-white outline-none"
                            v-bind:value="formModel.label"
                            v-on:input="formModel.onLabelInput"
                        />
                    </div>

                    <!-- 白色内容区域 -->
                    <div class="w-60 rounded-xl bg-white px-4 py-1 shadow-md">
                        <template v-if="formModel.showSummary">
                            <label class="mb-1 flex items-center justify-between text-sm font-semibold text-stone-800">
                                <!-- 左边：标题文字 -->
                                <span>摘要</span>
                                <!-- 右边：换行提示 + 字数统计 -->
                                <span class="flex items-center gap-2 text-[10px] font-normal text-stone-300">
                                    <kbd>
                                        <kbd
                                            class="rounded border border-stone-200 bg-stone-50 px-0.5 py-0.5 font-mono text-[10px] text-stone-500"
                                            >Ctrl</kbd
                                        >
                                        +
                                        <kbd
                                            class="rounded border border-stone-200 bg-stone-50 px-0.5 py-0.5 font-mono text-[10px] text-stone-500"
                                            >Enter</kbd
                                        >
                                    </kbd>
                                    <span> 换行&nbsp; </span>
                                    <span class="font-mono text-xs text-stone-400">
                                        {{ formModel.summary.length }}/80
                                    </span>
                                </span>
                            </label>
                            <textarea
                                rows="3"
                                maxlength="80"
                                class="[field-sizing:content] max-h-40 min-h-15 w-full resize-none border border-stone-200 px-1 py-1 text-sm text-slate-800 outline-none"
                                v-bind:value="formModel.summary"
                                v-on:input="formModel.onSummaryInput"
                            />
                        </template>
                    </div>
                </div>

                <!-- 撤销提示 -->
                <div class="flex-col-reverse pt-1.5 text-[10px] leading-none text-stone-400">
                    <kbd>
                        <kbd
                            class="rounded border border-stone-200 bg-stone-50 px-0.5 py-0.5 font-mono text-[10px] text-stone-500"
                        >
                            Esc</kbd
                        >
                        <span> 或 </span>
                        <kbd
                            class="rounded border border-stone-200 bg-stone-50 px-0.5 py-0.5 font-mono text-[10px] text-stone-500"
                            >right-click
                        </kbd>
                    </kbd>
                    <span>放弃更改</span>
                </div>
            </div>

            <!-- 操作双钮：仅新建草稿。-->
            <!-- 编辑窗改为点窗外 / Enter 保存，Esc / 右键取消。 -->
            <div
                v-if="formModel.showActions"
                class="flex flex-col items-center gap-1 rounded-full border border-stone-200 bg-stone-100/50 px-1 py-1.5 shadow-sm backdrop-blur-sm"
            >
                <button
                    type="button"
                    class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-300 bg-stone-50 text-red-400 transition-colors duration-150 hover:bg-stone-100"
                    v-bind:aria-label="'取消'"
                    v-on:click="formModel.onClose"
                >
                    <XMarkIcon class="pointer-events-none size-5 stroke-2" />
                </button>
                <button
                    type="button"
                    class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-stone-300 bg-stone-50 text-green-400 transition-colors duration-150 hover:bg-stone-100"
                    v-bind:aria-label="'确认'"
                    v-on:click="formModel.onConfirm"
                >
                    <CheckIcon class="pointer-events-none size-5 stroke-2" />
                </button>
            </div>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
/**
 * 节点/边浮空窗——新建草稿（DraftNode）与已有节点/边编辑共用同一模板。
 */

import { computed, watch, ref, onBeforeUnmount, nextTick } from 'vue'

import { XMarkIcon, CheckIcon } from '@heroicons/vue/24/outline'

import { useToolMediator } from '@/feature-tools/mediator'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { useRenderer } from '@/cytoscape/useRenderer'

import type { ComponentPublicInstance } from 'vue'
import type { NodeData, EdgeData, KnowledgeNodeData } from '@my-project/graph-engine'

const emit = defineEmits<{
    saved: []
}>()

const mediator = useToolMediator()
const floatingWindow = useFloatingWindow()
const renderer = useRenderer()

const draftNode = computed(() => mediator.activeHandler.value?.draftNode ?? null)

// 数据源切换：经 default handler 门面转发单例状态
const defaultHandler = mediator.defaultHandler
const floatingData = computed(() => defaultHandler.floatingWindowData ?? null)

// --- 编辑草稿 ---

const editingData = ref<NodeData | EdgeData | null>(null)

watch(floatingData, () => {
    editingData.value = null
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
    summary: string
    showSummary: boolean
    showActions: boolean
    onLabelInput: (event: Event) => void
    onSummaryInput: (event: Event) => void
    onConfirm: () => void
    onClose: () => void
}

const formModel = computed<FloatingFormModel | null>(() => {
    const draft = draftNode.value
    if (draft) {
        return {
            title: '新建节点',
            label: draft.label,
            summary: draft.summary,
            showSummary: true,
            showActions: true,
            onLabelInput: handleDraftLabelInput,
            onSummaryInput: handleDraftSummaryInput,
            onConfirm: () => {
                void confirm()
            },
            onClose: cancel,
        }
    }

    const data = floatingData.value
    if (data) {
        return {
            title: '编辑',
            label: editingData.value?.label ?? data.label ?? '',
            summary: isKnowledgeNode.value ? (((editingData.value ?? data) as KnowledgeNodeData).summary ?? '') : '',
            showSummary: isKnowledgeNode.value,
            showActions: false,
            onLabelInput: handleFloatingLabelInput,
            onSummaryInput: handleFloatingSummaryInput,
            onConfirm: () => {
                void confirm()
            },
            onClose: cancel,
        }
    }

    return null
})

/** 编辑窗开着（非草稿）。遮罩只在这条分支出现。 */
const editingWindowOpen = computed(() => formModel.value !== null && draftNode.value === null)

// --- 草稿模式（新建节点）---

function handleDraftLabelInput(event: Event): void {
    const target = event.target as HTMLInputElement

    mediator.activeHandler.value?.updateDraftNode?.({
        label: target.value,
    })
}

function handleDraftSummaryInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement

    mediator.activeHandler.value?.updateDraftNode?.({
        summary: target.value,
    })
}

async function handleConfirmDraftNode(): Promise<void> {
    const active = mediator.activeHandler.value
    if (!active?.draftNode) return

    await active.onConfirmFloatingWindowEdit?.(active.draftNode.label, active.draftNode.summary)
}

function handleCancelDraftNode(): void {
    mediator.activeHandler.value?.onCancelFloatingWindowEdit?.()
}

// --- 编辑模式（已有节点/边） ---

function handleFloatingLabelInput(event: Event): void {
    const target = event.target as HTMLInputElement
    const data = floatingData.value

    if (!data) return

    if (!editingData.value) {
        editingData.value = { ...data }
    }

    editingData.value = { ...editingData.value, label: target.value }
}

function handleFloatingSummaryInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement

    if (!isKnowledgeNode.value) return

    if (!editingData.value) {
        editingData.value = { ...floatingData.value! }
    }

    editingData.value = {
        ...(editingData.value as KnowledgeNodeData),
        summary: target.value,
    }
}

async function handleFloatingConfirm(): Promise<void> {
    if (!editingData.value) {
        // 无任何编辑则关闭浮空窗，不产生无变更的操作记录，也不提示已保存
        floatingWindow.close()
        return
    }

    const label = editingData.value.label ?? ''
    const summary = isKnowledgeNode.value ? ((editingData.value as KnowledgeNodeData).summary ?? '') : ''

    const saved = await mediator.activeHandler.value?.onConfirmFloatingWindowEdit?.(label, summary)

    // 失败时保留 editingData，输入不弹回旧值。成功时 close 已置空 floatingData，watch 会清草稿。
    if (saved) {
        emit('saved')
    }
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

    closeFloatingWindow()
}

function onScrimPointerDown(event: PointerEvent): void {
    // 右键走 contextmenu 取消，不能当成保存
    if (event.button !== 0) return

    // 停住冒泡：同一次点击否则会进错误面板的「点外面清校验」，把这次提交刚写上的失败结果清掉
    event.preventDefault()
    event.stopPropagation()
    void confirm()
}

// --- 键盘 ---

const labelInputEl = ref<HTMLInputElement | null>(null)

/**
 * 窗开着时的确认/取消键。捕获阶段拦截，避免导航卡片的文档级 Esc 再关侧栏。
 */
function onWindowKeydown(event: KeyboardEvent): void {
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

    // 搜索框、改名框等窗外汇入不抢 Enter
    if (isForeignField(target)) return

    event.preventDefault()
    event.stopPropagation()
    void confirm()
}

function insertNewline(textarea: HTMLTextAreaElement): void {
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const next = textarea.value.slice(0, start) + '\n' + textarea.value.slice(end)
    if (next.length > 80) return

    if (draftNode.value) {
        mediator.activeHandler.value?.updateDraftNode?.({ summary: next })
    } else if (isKnowledgeNode.value && floatingData.value) {
        if (!editingData.value) {
            editingData.value = { ...floatingData.value }
        }

        editingData.value = {
            ...(editingData.value as KnowledgeNodeData),
            summary: next,
        }
    }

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

// ── 浮空窗 锚定（popper） ──

/**
 * 当前锚定句柄（单实例）。
 *
 * @remarks
 * 重建（目标切换）与组件卸载前必须先 destroy——否则 Cytoscape 事件监听泄漏。
 */
let popperHandle: { update(): void; destroy(): void } | null = null

/**
 * 当前浮空窗根元素。
 *
 * @remarks
 * 草稿窗与编辑窗互斥显示，共用一个锚定根；v-if 切换时经 ref 回调更新。
 */
const windowRootEl = ref<HTMLElement | null>(null)

/**
 * 锚定目标 id：草稿窗取预览节点 nodeId，编辑窗取实体 id（node.id / edge.id）。
 */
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

// 目标 id 或根元素变化 → 重建锚定。flush: 'post' 保证根元素 ref 已就位（v-if 窗口渲染完成后）。
// 同时依赖 windowRootEl：组件重挂载时浮空窗状态（模块级单例）存活而根元素 ref 重建，
// 若只 watch 目标 id，immediate 触发时根元素未就位会漏建锚定。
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
    popperHandle?.destroy()
    popperHandle = null
})

/**
 * 浮空窗根元素注册回调：捕获锚定根。
 *
 * @param el - ref 回调参数（本窗口根元素是原生 div，卸载时为 null）
 */
function registerWindowRoot(el: Element | ComponentPublicInstance | null): void {
    // Vue 的 ref 回调参数类型较宽；本窗口根元素是原生 div，卸载时为 null
    const htmlEl = el instanceof HTMLElement ? el : null
    windowRootEl.value = htmlEl
}
</script>

<style scoped>
/* 托盘背景 / 标题卡背景 / 锚点圆点共用一处定义 */
.floating-window {
    --card-color: #ffb578;
}
</style>
