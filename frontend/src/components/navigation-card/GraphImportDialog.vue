<script lang="ts" setup>
/**
 * 导入选择弹窗：选择一个信封 JSON 文件，确认后把该文件作为导入请求上报。
 *
 * @remarks
 * 1. 本组件不读 store、不调用例层、不触发导入本身，File 只是信号载荷，
 *    预检与导入结果（冲突警告 / 刷新列表 / 失败反馈）全部由父组件处理。
 * 2. 选文件后立即上报 selectFile：父组件据此预检，冲突警告（同 ID 覆盖 / 根图同名）
 *    经 conflictWarning prop 回传，仅在非 null 时渲染（无冲突时不显示任何警告）。
 * 3. 确认按钮文案经 confirmLabel prop 下发（同名冲突时为“继续”，否则“确认导入”）。
 * 4. 预检状态经 inspectionPending / inspectionError 回传：预检完成前或预检失败时
 *    禁用确认；预检失败显示原因并允许重选。
 */

import { computed, nextTick, ref, watch } from 'vue'

import { ArrowDownTrayIcon, DocumentTextIcon, ExclamationTriangleIcon } from '@heroicons/vue/24/outline'

const props = defineProps<{
    visible: boolean
    conflictWarning: string | null
    confirmLabel: string
    inspectionPending: boolean
    inspectionError: string | null
}>()

const emits = defineEmits<{
    selectFile: [file: File]
    importFile: [file: File]
    close: []
}>()

const dialogElement = ref<HTMLElement | null>(null)

// 原生文件输入：display:none 的元素不可聚焦，由"选择文件"按钮代为触发
const fileInputElement = ref<HTMLInputElement | null>(null)

// 已选文件：弹窗内唯一的可提交状态，每次打开重置为新的一次导入
const selectedFile = ref<File | null>(null)

/** 最新一次选择的文件预检已完成且未失败时才可确认导入。 */
const canConfirmImport = computed<boolean>(() => {
    return selectedFile.value !== null && !props.inspectionPending && props.inspectionError === null
})

/** 已选文件名；未选文件为 null。 */
const selectedFileName = computed<string | null>(() => selectedFile.value?.name ?? null)

/** 已选文件大小文案（KB，一位小数）；大小是区分同名 / 相似文件名的凭据。 */
const selectedFileSizeText = computed<string | null>(() => {
    const file = selectedFile.value
    if (file === null) return null
    return `${(file.size / 1024).toFixed(1)} KB`
})

watch(
    () => props.visible,
    (visible) => {
        if (!visible) return
        selectedFile.value = null
        void nextTick(() => dialogElement.value?.focus())
    },
)

/**
 * 接管原生选择结果：记入待导入文件，并立即上报 selectFile。
 *
 * @remarks
 * 取到文件后立即清空 input 的 value：浏览器规则是 value 不变就不派发 change，
 * 不清空的话重选同一个文件会毫无反应（Safari 上即此现象）。
 */
function onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0] ?? null
    selectedFile.value = file
    input.value = '' // 不清空则重选同一个文件不触发 change
    if (file !== null) {
        emits('selectFile', file)
    }
}

/** 上报导入请求；未选文件、预检中或预检失败时不发信号（确认按钮同时处于禁用态）。 */
function confirmImport(): void {
    if (!canConfirmImport.value || selectedFile.value === null) return
    emits('importFile', selectedFile.value)
}
</script>

<template>
    <Teleport to="body">
        <Transition name="dialog-fade">
            <!-- 遮罩层 -->
            <div
                v-if="visible"
                class="import-dialog-overlay"
                v-on:pointerdown.stop
                v-on:click.self="emits('close')"
                v-on:keydown.esc.stop="emits('close')"
                v-on:contextmenu.prevent
            >
                <div
                    ref="dialogElement"
                    class="import-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="graph-import-dialog-title"
                    tabindex="-1"
                >
                    <div class="import-dialog-header">
                        <div class="import-dialog-heading">
                            <h2 id="graph-import-dialog-title" class="import-dialog-title">导入图数据</h2>
                            <p class="import-dialog-subtitle">选择本应用导出的 .json 文件，其图与子图将一并导入</p>
                        </div>
                        <button
                            type="button"
                            class="import-dialog-close"
                            v-bind:title="'关闭'"
                            v-on:click="emits('close')"
                        >
                            ×
                        </button>
                    </div>

                    <div class="panel-divider"></div>

                    <div class="import-dialog-section-label">导入文件</div>

                    <!-- 隐藏的原生 input 不可聚焦，由"选择文件"按钮代为触发（见 script 中 fileInputElement 注释） -->
                    <button type="button" class="import-file-picker" v-on:click="fileInputElement?.click()">
                        <ArrowDownTrayIcon class="import-file-picker-icon size-4" />
                        <span>{{ selectedFile ? '重新选择文件' : '选择文件' }}</span>
                    </button>

                    <div class="import-file-row" v-bind:title="selectedFileName ?? ''">
                        <DocumentTextIcon class="import-file-icon size-3.5" />
                        <span v-if="selectedFileName" class="import-file-name">{{ selectedFileName }}</span>
                        <span v-else class="import-file-empty">尚未选择文件</span>
                        <span v-if="selectedFileSizeText" class="import-file-size">{{ selectedFileSizeText }}</span>
                    </div>

                    <!-- 预检状态：最新一次选文件的预检完成前禁用确认 -->
                    <div v-if="inspectionPending" class="import-inspection-status" role="status">正在检查文件…</div>

                    <!-- 预检失败：显示原因并保持确认禁用，允许重新选择文件 -->
                    <div v-else-if="inspectionError !== null" class="import-inspection-error" role="alert">
                        <ExclamationTriangleIcon class="import-warning-icon size-3.5" />
                        <div class="import-warning-body">
                            <p class="import-warning-title">{{ inspectionError }}</p>
                            <p class="import-warning-text">请重新选择文件。</p>
                        </div>
                    </div>

                    <!-- 冲突警告：仅在父组件预检发现覆盖 / 同名冲突时渲染；无冲突不显示任何警告 -->
                    <div v-if="conflictWarning !== null" class="import-warning">
                        <ExclamationTriangleIcon class="import-warning-icon size-3.5" />
                        <div class="import-warning-body">
                            <p class="import-warning-title">{{ conflictWarning }}</p>
                        </div>
                    </div>

                    <div class="import-dialog-actions">
                        <button type="button" class="import-cancel-btn" v-on:click="emits('close')">取消</button>
                        <button
                            type="button"
                            class="import-confirm-btn"
                            v-bind:disabled="!canConfirmImport"
                            v-on:click="confirmImport"
                        >
                            {{ confirmLabel }}
                        </button>
                    </div>

                    <!-- 真正的文件选择经原生 input 完成（隐藏，由上面的按钮程序化触发） -->
                    <input
                        ref="fileInputElement"
                        type="file"
                        class="import-file-input"
                        accept=".json,application/json"
                        v-on:change="onFileChange"
                    />
                </div>
            </div>
        </Transition>
    </Teleport>
</template>

<style scoped>
/* ── 遮罩 ── */

.import-dialog-overlay {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(15, 23, 42, 0.32);
}

/* ── 弹窗卡片：宽度 / 留白 / 圆角与 GraphExportDialog 对齐 ── */

.import-dialog {
    width: 360px;
    max-width: 100%;
    max-height: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
    outline: none;
}

.import-dialog-header {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    gap: 8px;
}

.import-dialog-heading {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.import-dialog-title {
    margin: 0;
    color: #1e293b;
    font-size: 18px;
    font-weight: 600;
}

.import-dialog-subtitle {
    margin: 0;
    color: #94a3b8;
    font-size: 12px;
    line-height: 1.5;
}

.import-dialog-close {
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: #94a3b8;
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    transition:
        background 0.15s,
        color 0.15s;
}

.import-dialog-close:hover {
    background: #f1f5f9;
    color: #334155;
}

.import-dialog-section-label {
    padding: 0 2px;
    color: #94a3b8;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.04em;
}

/* ── 文件选择 ── */

.import-file-picker {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    background: #ffffff;
    color: #475569;
    font-size: 12px;
    cursor: pointer;
    transition:
        background 0.15s,
        border-color 0.15s,
        color 0.15s;
}

.import-file-picker:hover {
    background: #eff6ff;
    border-color: #bfdbfe;
    color: #2563eb;
}

.import-file-picker:focus-visible {
    outline: 2px solid rgba(59, 130, 246, 0.4);
    outline-offset: 1px;
}

.import-file-picker-icon {
    flex-shrink: 0;
}

/* 已选文件行：始终占位（未选时为空态文案），选中文件不引起排版跳动 */
.import-file-row {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    min-height: 24px;
    padding: 0 8px;
}

.import-file-icon {
    flex-shrink: 0;
    color: #94a3b8;
}

.import-file-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    color: #334155;
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.import-file-empty {
    flex: 1 1 auto;
    color: #94a3b8;
    font-size: 12px;
}

.import-file-size {
    flex-shrink: 0;
    color: #94a3b8;
    font-size: 11px;
}

/* 原生文件输入：仅作程序化触发入口，不参与布局与焦点 */
.import-file-input {
    display: none;
}

/* ── 预检状态 ── */

.import-inspection-status {
    padding: 0 8px;
    color: #64748b;
    font-size: 11px;
}

/* ── 覆盖警告 / 预检失败：与面板删除按钮同族，红色标记破坏性操作 ── */

.import-warning,
.import-inspection-error {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    gap: 6px;
    padding: 8px;
    border: 1px solid #fecaca;
    border-radius: 6px;
    background: #fef2f2;
}

.import-warning-icon {
    flex-shrink: 0;
    margin-top: 1px;
    color: #dc2626;
}

.import-warning-body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.import-warning-title {
    margin: 0;
    color: #991b1b;
    font-size: 12px;
    font-weight: 600;
    white-space: pre-line;
}

.import-warning-text {
    margin: 0;
    color: #b91c1c;
    font-size: 11px;
    line-height: 1.5;
}

/* ── 操作 ── */

.import-dialog-actions {
    display: flex;
    flex-direction: row;
    gap: 6px;
}

.import-cancel-btn,
.import-confirm-btn {
    flex: 1 1 0;
    padding: 6px 4px;
    border-radius: 6px;
    font-size: 12px;
    cursor: pointer;
    transition:
        background 0.15s,
        border-color 0.15s,
        color 0.15s;
}

.import-cancel-btn {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #475569;
}

.import-cancel-btn:hover {
    background: #f1f5f9;
    color: #1e293b;
}

/* 确认按钮与 NavigationPanel 的 .create-btn 同规格（蓝底白字，禁用降透明度） */
.import-confirm-btn {
    border: 1px solid #3b82f6;
    background: #3b82f6;
    color: #ffffff;
}

.import-confirm-btn:hover:not(:disabled) {
    background: #2563eb;
}

.import-confirm-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

.import-cancel-btn:focus-visible,
.import-confirm-btn:focus-visible {
    outline: 2px solid rgba(59, 130, 246, 0.4);
    outline-offset: 1px;
}

/* ── 出入场 ── */

.dialog-fade-enter-active,
.dialog-fade-leave-active {
    transition: opacity 0.18s ease;
}

.dialog-fade-enter-active .import-dialog,
.dialog-fade-leave-active .import-dialog {
    transition: transform 0.18s ease;
}

.dialog-fade-enter-from,
.dialog-fade-leave-to {
    opacity: 0;
}

.dialog-fade-enter-from .import-dialog,
.dialog-fade-leave-to .import-dialog {
    transform: translateY(8px) scale(0.98);
}

.panel-divider {
    height: 1px;
    margin: 2px 0;
    background: #e2e8f0;
}
</style>
