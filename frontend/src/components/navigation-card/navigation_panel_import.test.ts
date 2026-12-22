/**
 * NavigationPanel 导入预检编排与弹窗契约的组件测试（R05）。
 *
 * @remarks
 * 覆盖选文件后预检中禁用确认、过期预检结果丢弃、预检失败显示原因并允许重选，
 * 冲突警告（覆盖 / 同名合并）、确认按钮文案与改名授权传递，以及取消关闭不导入。
 * 用例层经 spy 注入可控预检 / 导入结果，预检返回值用 deferred 手动放行。
 */

import { createApp, h, nextTick } from 'vue'

import type { App } from 'vue'
import type { ImportInspection } from '@/graph/use-case/import_graphs'

import { useGraphImport } from '@/graph/use-case/import_graphs'
import { useGraphStore } from '@/graph/graph_store'
import { useNavigation } from '@/graph/use-case/useNavigation'

import NavigationPanel from './NavigationPanel.vue'

function createDeferred<T>(): {
    promise: Promise<T>
    resolve: (value: T) => void
} {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((resolvePromise) => {
        resolve = resolvePromise
    })
    return { promise, resolve }
}

async function flushUi(): Promise<void> {
    await Promise.resolve()
    await Promise.resolve()
    await nextTick()
}

describe('NavigationPanel 导入预检编排（R05）', () => {
    let app: App | null = null
    let container: HTMLDivElement
    let pendingInspections: ReturnType<typeof createDeferred<ImportInspection>>[]
    let importSpy: ReturnType<typeof vi.spyOn>

    beforeEach(async () => {
        container = document.createElement('div')
        document.body.appendChild(container)

        vi.spyOn(useNavigation(), 'listRootGraphInfos').mockResolvedValue([])

        pendingInspections = []
        const graphImport = useGraphImport()
        vi.spyOn(graphImport, 'inspectImportFile').mockImplementation(() => {
            const deferred = createDeferred<ImportInspection>()
            pendingInspections.push(deferred)
            return deferred.promise
        })
        importSpy = vi.spyOn(graphImport, 'importGraphTree').mockResolvedValue({ ok: true })

        app = createApp({
            setup() {
                return () =>
                    h(NavigationPanel, {
                        currentRootId: null,
                        panelOpensUpward: false,
                        panelAlignRight: false,
                        onSwitchRootGraph: () => {},
                        onClose: () => {},
                    })
            },
        })
        app.mount(container)
        await nextTick()
    })

    afterEach(() => {
        app?.unmount()
        app = null
        container.remove()
        document.body.innerHTML = ''
        vi.restoreAllMocks()
    })

    async function openImportDialog(): Promise<void> {
        const button = document.querySelector<HTMLButtonElement>('button[title="从 JSON 文件导入图数据"]')
        if (!button) throw new Error('未找到导入入口按钮')
        button.click()
        await nextTick()
    }

    function chooseFile(file: File): void {
        const input = document.querySelector<HTMLInputElement>('.import-file-input')
        if (!input) throw new Error('未找到导入文件输入')
        Object.defineProperty(input, 'files', { value: [file], configurable: true })
        input.dispatchEvent(new Event('change'))
    }

    function confirmButton(): HTMLButtonElement {
        const button = document.querySelector<HTMLButtonElement>('.import-confirm-btn')
        if (!button) throw new Error('未找到确认导入按钮')
        return button
    }

    test('预检完成前确认禁用，过期预检结果被丢弃，仅最新结果启用确认', async () => {
        await openImportDialog()
        const first = new File(['first'], 'first.json')
        const second = new File(['second'], 'second.json')

        chooseFile(first)
        await nextTick()
        expect(pendingInspections).toHaveLength(1)
        expect(confirmButton().disabled).toBe(true)
        expect(document.querySelector('.import-inspection-status')?.textContent).toContain('正在检查文件')

        // 预检未返回时重新选文件：新序号作废在途预检
        chooseFile(second)
        await nextTick()
        expect(pendingInspections).toHaveLength(2)
        expect(confirmButton().disabled).toBe(true)

        pendingInspections[0]!.resolve({
            parsedResult: true,
            conflictedTitles: ['旧文件冲突图'],
            duplicateTitles: [],
        })
        await flushUi()
        expect(confirmButton().disabled).toBe(true)
        expect(document.querySelector('.import-warning')).toBeNull()

        pendingInspections[1]!.resolve({
            parsedResult: true,
            conflictedTitles: ['新文件冲突图'],
            duplicateTitles: [],
        })
        await flushUi()
        expect(confirmButton().disabled).toBe(false)
        expect(confirmButton().textContent?.trim()).toBe('确认导入')
        expect(document.querySelector('.import-warning-title')?.textContent).toContain('新文件冲突图')

        confirmButton().click()
        await flushUi()
        expect(importSpy).toHaveBeenCalledTimes(1)
        expect(importSpy).toHaveBeenCalledWith(second, { renameDuplicateTitles: false })
    })

    test('预检失败显示原因并保持确认禁用，重选成功后可确认导入', async () => {
        await openImportDialog()
        const bad = new File(['bad'], 'bad.json')
        const good = new File(['good'], 'good.json')

        chooseFile(bad)
        await nextTick()
        pendingInspections[0]!.resolve({ parsedResult: false, reason: 'malformed-json' })
        await flushUi()

        expect(document.querySelector('.import-inspection-error')?.textContent).toContain('预检失败')
        expect(document.querySelector('.import-inspection-error')?.textContent).toContain('不是合法的 JSON')
        expect(confirmButton().disabled).toBe(true)
        confirmButton().click()
        expect(importSpy).not.toHaveBeenCalled()

        // 重选文件：失败提示清除，进入新一次预检
        chooseFile(good)
        await nextTick()
        expect(pendingInspections).toHaveLength(2)
        expect(document.querySelector('.import-inspection-error')).toBeNull()
        expect(confirmButton().disabled).toBe(true)

        pendingInspections[1]!.resolve({ parsedResult: true, conflictedTitles: [], duplicateTitles: [] })
        await flushUi()

        expect(confirmButton().disabled).toBe(false)
        expect(confirmButton().textContent?.trim()).toBe('确认导入')
        expect(document.querySelector('.import-warning')).toBeNull()
        confirmButton().click()
        await flushUi()
        expect(importSpy).toHaveBeenCalledWith(good, { renameDuplicateTitles: false })
    })

    test('同名与覆盖冲突合并警告，确认按钮显示“继续”并传改名授权', async () => {
        await openImportDialog()
        const file = new File(['merged'], 'merged.json')
        chooseFile(file)
        await nextTick()

        pendingInspections[0]!.resolve({
            parsedResult: true,
            conflictedTitles: ['旧图'],
            duplicateTitles: ['C'],
        })
        await flushUi()

        const warning = document.querySelector('.import-warning')
        expect(warning?.textContent).toContain('此操作会覆盖当前已有图谱“旧图”')
        expect(warning?.textContent).toContain('导入的根图谱“C”与已有根图谱同名\n选择“继续”将自动改名后导入')
        expect(confirmButton().textContent?.trim()).toBe('继续')

        confirmButton().click()
        await flushUi()
        expect(importSpy).toHaveBeenCalledTimes(1)
        expect(importSpy).toHaveBeenCalledWith(file, { renameDuplicateTitles: true })
    })

    test('多棵覆盖与多棵同名冲突给出首项与数量', async () => {
        await openImportDialog()
        const file = new File(['multi'], 'multi.json')
        chooseFile(file)
        await nextTick()

        pendingInspections[0]!.resolve({
            parsedResult: true,
            conflictedTitles: ['旧一', '旧二'],
            duplicateTitles: ['同名一', '同名二'],
        })
        await flushUi()

        const warningText = document.querySelector('.import-warning')?.textContent ?? ''
        expect(warningText).toContain('此操作会覆盖当前已有图谱“旧一”等 2 棵')
        expect(warningText).toContain('导入的根图谱“同名一”等 2 个与已有根图谱同名\n选择“继续”将自动改名后导入')
        expect(confirmButton().textContent?.trim()).toBe('继续')
    })

    test('取消关闭不调用导入，重开后复位警告与按钮文案', async () => {
        await openImportDialog()
        const file = new File(['cancel'], 'cancel.json')
        chooseFile(file)
        await nextTick()

        pendingInspections[0]!.resolve({
            parsedResult: true,
            conflictedTitles: [],
            duplicateTitles: ['C'],
        })
        await flushUi()
        expect(confirmButton().textContent?.trim()).toBe('继续')

        document.querySelector<HTMLButtonElement>('.import-cancel-btn')!.click()
        await flushUi()
        // 关闭弹窗走淡出过渡：等离场子树卸载后再断言 DOM
        await new Promise((resolve) => setTimeout(resolve, 250))

        expect(importSpy).not.toHaveBeenCalled()
        expect(document.querySelector('.import-warning')).toBeNull()

        await openImportDialog()
        expect(confirmButton().textContent?.trim()).toBe('确认导入')
        expect(document.querySelector('.import-warning')).toBeNull()
    })

    test('title-conflict 失败不覆盖存储错误通道，保留用例层写入的校验状态', async () => {
        await openImportDialog()
        const file = new File(['conflict'], 'conflict.json')
        chooseFile(file)
        await nextTick()

        pendingInspections[0]!.resolve({ parsedResult: true, conflictedTitles: [], duplicateTitles: ['C'] })
        await flushUi()

        const store = useGraphStore()
        const sentinelValidation = { valid: false, issues: [] }
        store.lastValidationResult = sentinelValidation
        store.storageError = null
        importSpy.mockResolvedValueOnce({ ok: false, reason: 'title-conflict' })

        confirmButton().click()
        await flushUi()

        expect(importSpy).toHaveBeenCalledWith(file, { renameDuplicateTitles: true })
        expect(store.storageError).toBeNull()
        expect(store.lastValidationResult).toBe(sentinelValidation)
    })
})
