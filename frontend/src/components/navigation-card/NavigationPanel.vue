<script lang="ts" setup>
/**
 * 导航面板：根图谱的列表管理（切换 / 重命名 / 级联删除）与图数据导入 / 导出入口。浮层，不参与 Dock 尺寸计算。
 *
 * @remarks
 * 1. 面板每次展开（组件挂载）自动刷新根图谱列表。
 * 2. 点击根图谱即切换；"当前"图以蓝色高亮区分（无文字徽标）。
 * 3. 更名为行内编辑：点击铅笔进入输入态（预填 + 聚焦），Enter / 失焦确认，Esc 取消。
 * 4. 删除需二次点击确认；当前根图不渲染删除按钮（更名按钮仍渲染，更名对当前根图允许）。
 * 5. 编辑态与删除 armed 态互斥：同一行同一时刻只处于一种操作状态。
 * 6. 本组件自管理 rootInfos / newRootTitle / editingId / editTitle / armedDeleteId 状态；
 *    校验失败不在就地提示，错误消息统一由画布通知面板展示，组件只按 gate 结果拦截并保持编辑态。
 * 7. 导出选择弹窗为受控子组件：显隐（exportDialogVisible）与导出调用在本组件，
 *    弹窗只上报选中项与关闭。一次操作只导出一棵图谱树（规避浏览器连续多文件下载拦截）。
 * 8. 导入弹窗同为受控子组件：显隐（importDialogVisible）与预检 / 导入调用在本组件，
 *    弹窗只上报所选文件、确认与关闭。选文件后立即预检：预检中 / 预检失败 / 冲突警告
 *    经 prop 下发（无冲突不显示）；仅最新一次预检完成才允许确认，过期结果丢弃；
 *    预检失败显示原因并允许重选；冲突含同 ID 覆盖与根图同名：同名时确认按钮为“继续”，
 *    确认导入传递自动改名授权（只改信封内根图标题，不改已有根图）；导入成功后仅刷新根图谱列表，
 *    不强制切图；导入失败反馈经既有通道（storageError / lastValidationResult），不新开提示机制。
 */

import { ref, computed, onMounted, nextTick } from 'vue'

import type { GraphId } from '@my-project/graph-engine'
import type { RootGraphInfo } from '@/graph/use-case/useNavigation'
import type { ImportFailureReason } from '@/graph/use-case/import_graphs'

import { PlusIcon, TrashIcon, PencilIcon, ArrowDownTrayIcon, ArrowUpTrayIcon } from '@heroicons/vue/24/outline'
import AsterismLogo from '@/assets/icon-asterism.svg?component'

import { useGraphStore } from '@/graph/graph_store'
import { useNavigation } from '@/graph/use-case/useNavigation'
import { useGraphExport } from '@/graph/use-case/export_graphs'
import { useGraphImport } from '@/graph/use-case/import_graphs'
import { hasEmptyRootTitle } from '@/graph/use-case/semantic_gate'

import GraphExportDialog from './GraphExportDialog.vue'
import GraphImportDialog from './GraphImportDialog.vue'

// ── 共享（跨组复用的常量、组件契约与用例单例） ──
const ROOT_TITLE_MAX_LENGTH = 40

const props = defineProps<{
    currentRootId: GraphId | null
    panelOpensUpward: boolean
    panelAlignRight: boolean
}>()

const emits = defineEmits<{
    switchRootGraph: [graphId: GraphId]
    close: []
}>()

const navigation = useNavigation()
const graphExport = useGraphExport()
const graphImport = useGraphImport()

// ── 根图谱列表（模板 <ul class="root-list">：列表项 + 行内重命名 + 删除） ──
const rootInfos = ref<RootGraphInfo[]>([])
const editingId = ref<GraphId | null>(null)
const editTitle = ref('')
const editInputEl = ref<HTMLInputElement | null>(null)
const armedDeleteId = ref<GraphId | null>(null)

function selectRootGraph(info: RootGraphInfo): void {
    if (info.id !== props.currentRootId) {
        emits('switchRootGraph', info.id)
    }
    emits('close')
}

/**
 * 提交行内更名。
 *
 * @remarks
 * 空名 / 重名由用例层 gate 判定（EMPTY_TITLE / TITLE_DUPLICATE issue 写入
 * lastValidationResult 并随返回值透传），失败时保持编辑态、不提交；
 * 成功时退出编辑态并刷新列表。失败消息不在本组件就地展示，由画布通知面板统一呈现。
 */
async function confirmRename(): Promise<void> {
    const targetId = editingId.value
    if (targetId === null) return

    const title = editTitle.value.trim()

    const validation = await navigation.renameRootGraph(targetId, title)
    if (validation.valid) {
        cancelRename()
        await refreshRootInfos()
    }
    // 失败（含 gate 的 EMPTY_TITLE / TITLE_DUPLICATE）：保持编辑态，消息由画布通知面板展示
}

function cancelRename(): void {
    editingId.value = null
    editTitle.value = ''
}

/**
 * 输入框失焦确认。
 *
 * @remarks
 * 焦点移到行操作按钮（铅笔 / 删除）时不提交：点击铅笔会切换编辑目标、
 * 点击删除会取消编辑（requestDeleteRoot），提前提交会误改标题。
 */
function onRenameBlur(event: FocusEvent): void {
    if (editingId.value === null) return

    const next = event.relatedTarget as HTMLElement | null
    if (next && next.closest('.root-rename-btn, .root-delete-btn')) return

    void confirmRename()
}

/**
 * 进入某行的行内编辑态：预填当前标题并在下一帧聚焦输入框。
 *
 * @remarks
 * 与删除 armed 态互斥：进入编辑清空 armedDeleteId（同一行同一时刻只处于一种操作状态）。
 *
 * @param info - 目标根图谱列表项
 */
function startRename(info: RootGraphInfo): void {
    editingId.value = info.id
    editTitle.value = info.title
    armedDeleteId.value = null
    void nextTick(() => editInputEl.value?.focus())
}

/**
 * 删除根图谱入口：第一次点击进入待确认态，第二次点击执行级联删除。
 *
 * @remarks
 * 1. 当前浏览中的根图不可删除。
 * 2. 确认后经导航用例层 deleteGraphTree 级联删除整棵图谱树。
 * 3. 与行内编辑互斥：任何删除点击先取消编辑态（编辑内容不提交）。
 */
async function requestDeleteRoot(info: RootGraphInfo): Promise<void> {
    if (info.id === props.currentRootId) return

    // 互斥：点击删除时清空编辑态（失焦确认对操作按钮跳过，这里显式取消）
    cancelRename()

    if (armedDeleteId.value === info.id) {
        await navigation.deleteGraphTree(info.id)
        armedDeleteId.value = null
        await refreshRootInfos()
        return
    }

    armedDeleteId.value = info.id
}

async function refreshRootInfos(): Promise<void> {
    rootInfos.value = await navigation.listRootGraphInfos()
}
onMounted(() => {
    void refreshRootInfos()
})

// ── 新建根图谱（模板 <form class="create-row">） ──
const newRootTitle = ref('')
const canCreate = computed(() => !hasEmptyRootTitle(newRootTitle.value))
async function createAndSwitch(): Promise<void> {
    const title = newRootTitle.value.trim()

    const graphId = await navigation.createRootGraph(title)
    if (graphId === null) {
        // 失败（空名 / 重名）：不切图，也不在本组件就地提示
        return
    }

    newRootTitle.value = ''

    emits('switchRootGraph', graphId)
    await refreshRootInfos()
    emits('close')
}

// ── 操作栏（模板 .data-io-row：导出 / 导入入口） ──
/** 打开导出选择弹窗。打开前刷新列表，保证弹窗内的可导出单位与持久化一致。 */
async function openExportDialog(): Promise<void> {
    await refreshRootInfos()
    exportDialogVisible.value = true
}

/** 打开导入弹窗：作废在途预检，每次打开都是一次新的导入。 */
function openImportDialog(): void {
    importInspectionSequence += 1
    resetImportInspectionState()
    importDialogVisible.value = true
}

/** 关闭导入弹窗：作废在途预检并复位预检状态。 */
function closeImportDialog(): void {
    importInspectionSequence += 1
    resetImportInspectionState()
    importDialogVisible.value = false
}

// ── 图数据导出（模板 <GraphExportDialog>） ──
// 导出失败文案（按用例层 ExportResult 的失败成因区分），经既有存储错误通道展示
const EXPORT_FAILURE_MESSAGES: Record<'unavailable' | 'unknown', string> = {
    unavailable: '导出失败：浏览器存储不可用',
    unknown: '导出失败：未知错误',
}

const exportDialogVisible = ref(false)

/**
 * 导出一棵图谱树（弹窗选中项的落地处理）。
 *
 * @remarks
 * 1. 先关弹窗，再触发导出：失败反馈落在通知面板（z-index 998），不关弹窗会被遮罩盖住。
 * 2. 已关弹窗后的重复选中直接忽略：淡出期内连点仍可能再报一次选中，忽略它才保证
 *    一次操作只落一个文件（规避浏览器对连续多文件下载的拦截）。
 * 3. 失败反馈走既有存储错误通道（Graph.vue 按 graphStore.storageError 渲染），不新开提示机制。
 *
 * @param rootId - 选中的根图 ID，其整棵树（含全部子图）为一个导出文件。
 */
async function handleExportRootGraph(rootId: GraphId): Promise<void> {
    if (!exportDialogVisible.value) return

    exportDialogVisible.value = false

    const result = await graphExport.exportGraphTree(rootId)
    if (result.ok) return

    useGraphStore().storageError = {
        reason: result.reason,
        message: EXPORT_FAILURE_MESSAGES[result.reason],
    }
}

// ── 图数据导入（模板 <GraphImportDialog>） ──
// 导入失败文案（仅文件层面的三种成因）
// 其余两类成因已在用例层落通道（invalid-registry → lastValidationResult；storage-failed →
// storageError），此处不重复写入，见 reportFileLevelImportFailure 的 @remarks。
const IMPORT_FAILURE_MESSAGES: Record<'unreadable-file' | 'malformed-json' | 'invalid-envelope', string> = {
    'unreadable-file': '无法读取所选文件',
    'malformed-json': '文件内容不是合法的 JSON',
    'invalid-envelope': '文件不是本应用导出的图数据',
}

// 预检失败文案（含候选校验 invalid-registry；title-conflict 仅确认路径产生，预检不返回但类型需齐全）
const INSPECTION_FAILURE_MESSAGES: Record<ImportFailureReason, string> = {
    'unreadable-file': '预检失败：无法读取所选文件',
    'malformed-json': '预检失败：文件内容不是合法的 JSON',
    'invalid-envelope': '预检失败：文件不是本应用导出的图数据',
    'invalid-registry': '预检失败：图数据未通过注册表校验',
    'storage-failed': '预检失败：未知存储错误',
    'title-conflict': '预检失败：根图谱标题重名',
}

const importDialogVisible = ref(false)

// 冲突警告：预检发现同 ID 覆盖或根图同名时成句（经弹窗 conflictWarning prop 下发）；无冲突 / 预检失败为 null
const importConflictWarning = ref<string | null>(null)

// 预检中 / 预检失败原因：经弹窗 prop 控制确认可用性与失败提示
const importInspectionPending = ref(false)
const importInspectionError = ref<string | null>(null)

// 本次预检需自动改名同名根图（确认按钮文案与 importGraphTree 改名授权依据）
const inspectedImportNeedsRename = ref(false)

// 预检序号：新选文件 / 重新打开或关闭弹窗时递增；在途预检的过期结果一律丢弃
let importInspectionSequence = 0

// 已通过最新一次预检的文件；null 表示无有效预检结果（预检中 / 失败 / 已复位）
let inspectedImportFile: File | null = null

/**
 * 预检所选文件（弹窗上报 selectFile 后的落地处理）。
 *
 * @remarks
 * 1. 预检只读、结果仅作提示：冲突警告经 conflictWarning 下发，null 表示不显示任何警告；
 *    同名冲突另标记需改名授权。
 * 2. 预检期间置 pending，预检完成前确认按钮保持禁用；预检失败只在弹窗显示原因，
 *    不写全局通道，校验信息留给确认路径按既有规则上报。
 * 3. 过期预检丢弃：期间又选了新文件或弹窗已关闭时，结果不落任何用户可见状态。
 *
 * @param file - 弹窗中刚选中的待导入文件
 */
async function handleImportSelectFile(file: File): Promise<void> {
    if (!importDialogVisible.value) return

    const sequence = ++importInspectionSequence
    resetImportInspectionState()
    importInspectionPending.value = true

    let inspection: Awaited<ReturnType<typeof graphImport.inspectImportFile>>
    try {
        inspection = await graphImport.inspectImportFile(file)
    } catch {
        if (sequence !== importInspectionSequence || !importDialogVisible.value) return
        importInspectionPending.value = false
        importInspectionError.value = INSPECTION_FAILURE_MESSAGES['storage-failed']
        return
    }
    if (sequence !== importInspectionSequence || !importDialogVisible.value) return

    importInspectionPending.value = false
    if (!inspection.parsedResult) {
        importInspectionError.value = INSPECTION_FAILURE_MESSAGES[inspection.reason]
        return
    }

    inspectedImportFile = file
    inspectedImportNeedsRename.value = inspection.duplicateTitles.length > 0
    importConflictWarning.value = composeImportConflictWarning(inspection.conflictedTitles, inspection.duplicateTitles)
}

/**
 * 导入一个信封文件（弹窗确认后的落地处理）。
 *
 * @remarks
 * 1. 只接受当前文件最新一次预检通过后的确认：在途 / 失败 / 已复位时无有效预检文件，直接忽略。
 * 2. 先关弹窗并复位预检状态，再触发导入：失败反馈落在通知面板（z-index 998），
 *    不关弹窗会被遮罩盖住；预检提示随本次确认失效，下次打开重新预检。
 * 3. 已关弹窗后的重复确认直接忽略：同一次确认在淡出期内连点可能再报一次，忽略它才保证
 *    一次确认只落一次导入（导入是覆盖写，重复执行会再写一遍同一份数据）。
 * 4. 失败反馈按成因分道，均用既有通道，不新开提示机制：文件层面三种经
 *    reportFileLevelImportFailure 写 storageError，invalid-registry / storage-failed /
 *    title-conflict 由用例层落通道（见该辅助）。
 *    选文件时的预检失败不上报，故本确认路径是本组件唯一的失败上报点。
 *
 * @param file - 弹窗中确认的待导入文件
 */
async function handleImportFile(file: File): Promise<void> {
    if (!importDialogVisible.value) return
    if (inspectedImportFile !== file) return

    // 先取改名授权：closeImportDialog 会复位预检状态（含改名标记）
    const renameDuplicateTitles = inspectedImportNeedsRename.value
    closeImportDialog()

    const result = await graphImport.importGraphTree(file, { renameDuplicateTitles })
    if (result.ok) {
        await refreshRootInfos()
        return
    }

    reportFileLevelImportFailure(result.reason)
}

/**
 * 复位导入预检状态：冲突警告 / 预检中 / 失败原因 / 改名标记 / 已检文件。
 */
function resetImportInspectionState(): void {
    importConflictWarning.value = null
    importInspectionPending.value = false
    importInspectionError.value = null
    inspectedImportNeedsRename.value = false
    inspectedImportFile = null
}

/**
 * 由两类冲突成句：无冲突 null；多类并存时以“；”连接覆盖提示与自动改名提示。
 */
function composeImportConflictWarning(conflictedTitles: string[], duplicateTitles: string[]): string | null {
    const parts: string[] = []

    const overwriteWarning = composeImportOverwriteWarning(conflictedTitles)
    if (overwriteWarning !== null) parts.push(overwriteWarning)

    const renameWarning = composeImportRenameWarning(duplicateTitles)
    if (renameWarning !== null) parts.push(renameWarning)

    return parts.length > 0 ? parts.join('；') : null
}

/**
 * 同 ID 覆盖提示：无冲突 null；恰 1 棵给标题；多棵给首个 + 总数（不静默丢弃）。
 */
function composeImportOverwriteWarning(conflictedTitles: string[]): string | null {
    const firstTitle = conflictedTitles[0]
    if (firstTitle === undefined) return null

    if (conflictedTitles.length === 1) {
        return `此操作会覆盖当前已有图谱“${firstTitle}”`
    }
    return `此操作会覆盖当前已有图谱“${firstTitle}”等 ${conflictedTitles.length} 棵`
}

/**
 * 根图同名自动改名提示：无冲突 null；恰 1 棵给标题；多棵给首个 + 总数（不静默丢弃）。
 */
function composeImportRenameWarning(duplicateTitles: string[]): string | null {
    const firstTitle = duplicateTitles[0]
    if (firstTitle === undefined) return null

    if (duplicateTitles.length === 1) {
        return `导入的根图谱“${firstTitle}”与已有根图谱同名\n选择“继续”将自动改名后导入`
    }
    return `导入的根图谱“${firstTitle}”等 ${duplicateTitles.length} 个与已有根图谱同名\n选择“继续”将自动改名后导入`
}

/**
 * 上报文件层面的导入失败（写入既有存储错误通道）；非文件层面则不动。
 *
 * @remarks
 * 只在确认路径（handleImportFile）调用：选文件时的预检失败一律不上报。
 * 仅处理 unreadable-file / malformed-json / invalid-envelope 三种：用例层不写它们，
 * 不写就没有任何用户可见反馈；其成因不属介质写入失败，reason 取 'unknown'
 * （Graph.vue 只消费 message）。
 *
 * invalid-registry / storage-failed / title-conflict 不在此处写：用例层持有真实细节
 * （引擎校验结果 / WriteFailureReason / TITLE_DUPLICATE issues），已分别写 lastValidationResult
 * 与 storageError。若在此覆盖，前者会因“存储错误优先”的展示规则盖掉真实的校验问题，
 * 后者会丢掉“空间不足”这类可行动信息。
 *
 * @param reason - 导入失败成因
 */
function reportFileLevelImportFailure(reason: ImportFailureReason): void {
    if (reason === 'invalid-registry' || reason === 'storage-failed' || reason === 'title-conflict') return

    useGraphStore().storageError = {
        reason: 'unknown',
        message: IMPORT_FAILURE_MESSAGES[reason],
    }
}
</script>

<template>
    <div
        class="floating-panel"
        v-bind:class="{
            'opens-upward': panelOpensUpward,
            'align-right': panelAlignRight,
        }"
    >
        <div class="panel-section-label">根图谱</div>

        <ul class="root-list">
            <li v-for="info in rootInfos" v-bind:key="info.id">
                <button
                    v-if="editingId !== info.id"
                    type="button"
                    class="root-item"
                    v-bind:class="{ current: info.id === currentRootId }"
                    v-on:click="selectRootGraph(info)"
                >
                    <AsterismLogo class="root-item-icon size-3.5" />
                    <span class="root-item-title">{{ info.title }}</span>
                </button>
                <span v-else class="root-edit-row">
                    <AsterismLogo class="root-item-icon size-3.5" />
                    <input
                        v-bind:ref="(el) => (editInputEl = el as HTMLInputElement | null)"
                        v-model="editTitle"
                        type="text"
                        class="root-edit-input"
                        v-bind:maxlength="ROOT_TITLE_MAX_LENGTH"
                        v-on:keydown.enter.prevent="confirmRename"
                        v-on:keydown.esc.prevent="cancelRename"
                        v-on:blur="onRenameBlur"
                    />
                </span>
                <button
                    type="button"
                    class="root-rename-btn"
                    v-bind:title="'重命名图谱'"
                    v-on:click.stop="startRename(info)"
                >
                    <PencilIcon class="size-3.5" />
                </button>
                <button
                    v-if="info.id !== currentRootId"
                    type="button"
                    class="root-delete-btn"
                    v-bind:class="{ armed: armedDeleteId === info.id }"
                    v-bind:title="armedDeleteId === info.id ? '再次点击确认删除（含全部子图）' : '删除图谱'"
                    v-on:click.stop="requestDeleteRoot(info)"
                >
                    <span v-if="armedDeleteId === info.id">确认</span>
                    <TrashIcon v-else class="size-3.5" />
                </button>
            </li>
        </ul>

        <form class="create-row" v-on:submit.prevent="createAndSwitch">
            <input
                v-model="newRootTitle"
                type="text"
                class="text-input"
                placeholder="新根图谱名称…"
                v-bind:maxlength="ROOT_TITLE_MAX_LENGTH"
            />
            <button type="submit" class="create-btn" v-bind:disabled="!canCreate" v-bind:title="'创建并切换'">
                <PlusIcon class="size-4" />
            </button>
        </form>

        <div class="panel-divider"></div>

        <div class="data-io-row">
            <button
                type="button"
                class="btn-secondary data-io-btn"
                v-bind:title="'导出图谱树为 JSON 文件'"
                v-on:click="openExportDialog"
            >
                <ArrowUpTrayIcon class="size-4" />
                <span>导出</span>
            </button>
            <button
                type="button"
                class="btn-secondary data-io-btn"
                v-bind:title="'从 JSON 文件导入图数据'"
                v-on:click="openImportDialog"
            >
                <ArrowDownTrayIcon class="size-4" />
                <span>导入</span>
            </button>
        </div>

        <GraphExportDialog
            v-bind:visible="exportDialogVisible"
            v-bind:root-infos="rootInfos"
            v-on:select-root-graph="handleExportRootGraph"
            v-on:close="exportDialogVisible = false"
        />

        <GraphImportDialog
            v-bind:visible="importDialogVisible"
            v-bind:conflict-warning="importConflictWarning"
            v-bind:confirm-label="inspectedImportNeedsRename ? '继续' : '确认导入'"
            v-bind:inspection-pending="importInspectionPending"
            v-bind:inspection-error="importInspectionError"
            v-on:select-file="handleImportSelectFile"
            v-on:import-file="handleImportFile"
            v-on:close="closeImportDialog"
        />
    </div>
</template>

<style scoped>
@import './panel-shared.css';

.panel-section-label {
    padding: 0 2px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: #94a3b8;
}

.root-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 220px;
    overflow-y: auto;
}

.root-list li {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 4px;
}

.root-item {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border: 1px solid transparent;
    background: transparent;
    border-radius: 6px;
    color: #334155;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    transition: background 0.15s;
}

.root-item:hover {
    background: #f1f5f9;
}

.root-item.current {
    background: #eff6ff;
    border-color: #bfdbfe;
    color: #1d4ed8;
}

.root-item-icon {
    flex-shrink: 0;
    color: #94a3b8;
}

.root-item.current .root-item-icon {
    color: #3b82f6;
}

.root-item-title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
}

/* 行内编辑：替换标题区的输入行（与 .root-item 同规格，行高一致） */
.root-edit-row {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border: 1px solid #bfdbfe;
    border-radius: 6px;
    background: #f8fafc;
}

.root-edit-input {
    flex: 1 1 auto;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: #334155;
    font-size: 13px;
}

/* 行操作按钮（更名 + 删除）：行悬浮显现，同规格（size-3.5 图标、flex 居中） */
.root-rename-btn,
.root-delete-btn {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 24px;
    height: 24px;
    padding: 0 4px;
    border: 1px solid transparent;
    background: transparent;
    border-radius: 5px;
    color: #94a3b8;
    font-size: 11px;
    cursor: pointer;
    opacity: 0;
    transition:
        opacity 0.15s,
        background 0.15s,
        color 0.15s;
}

.root-list li:hover .root-rename-btn,
.root-list li:hover .root-delete-btn,
.root-delete-btn.armed {
    opacity: 1;
}

.root-rename-btn:hover {
    background: #eff6ff;
    color: #3b82f6;
}

.root-delete-btn:hover {
    background: #fef2f2;
    color: #dc2626;
}

.root-delete-btn.armed {
    background: #dc2626;
    border-color: #dc2626;
    color: #ffffff;
    font-weight: 600;
}

.create-row {
    display: flex;
    flex-direction: row;
    gap: 6px;
}

.create-btn {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    border: 1px solid #3b82f6;
    border-radius: 6px;
    background: #3b82f6;
    color: #ffffff;
    cursor: pointer;
    transition: background 0.15s;
}

.create-btn:hover:not(:disabled) {
    background: #2563eb;
}

.create-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

/* ── 导出 / 导入入口 ── */

.panel-divider {
    height: 1px;
    margin: 2px 0;
    background: #e2e8f0;
}

.data-io-row {
    display: flex;
    flex-direction: row;
    gap: 6px;
}

.data-io-btn {
    flex: 1 1 0;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 5px 4px;
    border-radius: 6px;
    font-size: 12px;
}
</style>
