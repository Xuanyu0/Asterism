/**
 * GraphImportDialog 预检确认门禁的组件测试（R05）。
 *
 * @remarks
 * 覆盖预检中禁用确认、预检失败显示原因并保持禁用、成功后才可确认与覆盖警告展示。
 * 父组件职责（预检 / 导入）在此以 props 变化与 emits 断言模拟。
 */

import { createApp, h, nextTick, reactive } from 'vue'

import type { App } from 'vue'

import GraphImportDialog from './GraphImportDialog.vue'

describe('GraphImportDialog 预检确认门禁（R05）', () => {
    let app: App | null = null
    let container: HTMLDivElement

    beforeEach(() => {
        container = document.createElement('div')
        document.body.appendChild(container)
    })

    afterEach(() => {
        app?.unmount()
        app = null
        container.remove()
        document.body.innerHTML = ''
    })

    function mountDialog() {
        const props = reactive({
            visible: true,
            overwriteWarning: null as string | null,
            inspectionPending: false,
            inspectionError: null as string | null,
        })
        const emitted: { event: string; file: File | null }[] = []

        app = createApp({
            setup() {
                return () =>
                    h(GraphImportDialog, {
                        visible: props.visible,
                        overwriteWarning: props.overwriteWarning,
                        inspectionPending: props.inspectionPending,
                        inspectionError: props.inspectionError,
                        onSelectFile: (file: File) => emitted.push({ event: 'selectFile', file }),
                        onImportFile: (file: File) => emitted.push({ event: 'importFile', file }),
                        onClose: () => emitted.push({ event: 'close', file: null }),
                    })
            },
        })
        app.mount(container)
        return { props, emitted }
    }

    function chooseFile(file: File): void {
        const input = document.querySelector<HTMLInputElement>('.import-file-input')
        if (!input) throw new Error('未找到导入文件输入')
        Object.defineProperty(input, 'files', { value: [file], configurable: true })
        input.dispatchEvent(new Event('change'))
    }

    test('预检中禁用确认，预检完成且无错误后才允许确认', async () => {
        const { props, emitted } = mountDialog()
        await nextTick()
        const file = new File(['{}'], 'backup.json', { type: 'application/json' })

        expect(document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.disabled).toBe(true)

        chooseFile(file)
        await nextTick()
        expect(emitted.filter((item) => item.event === 'selectFile').map((item) => item.file)).toEqual([file])

        props.inspectionPending = true
        await nextTick()
        expect(document.querySelector('.import-inspection-status')?.textContent).toContain('正在检查文件')
        expect(document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.disabled).toBe(true)
        document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.click()
        expect(emitted.some((item) => item.event === 'importFile')).toBe(false)

        props.inspectionPending = false
        props.overwriteWarning = '此操作会覆盖当前已有图谱「冲突图」'
        await nextTick()
        expect(document.querySelector('.import-warning')?.textContent).toContain('覆盖当前已有图谱')
        expect(document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.disabled).toBe(false)
        document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.click()
        expect(emitted.filter((item) => item.event === 'importFile').map((item) => item.file)).toEqual([file])
    })

    test('预检失败显示原因并保持确认禁用，允许重新选择文件', async () => {
        const { props, emitted } = mountDialog()
        await nextTick()
        const first = new File(['bad'], 'bad.json')
        chooseFile(first)
        await nextTick()

        props.inspectionPending = false
        props.inspectionError = '预检失败：文件内容不是合法的 JSON'
        await nextTick()

        expect(document.querySelector('.import-inspection-error')?.textContent).toContain('不是合法的 JSON')
        expect(document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.disabled).toBe(true)
        document.querySelector<HTMLButtonElement>('.import-confirm-btn')!.click()
        expect(emitted.some((item) => item.event === 'importFile')).toBe(false)

        const second = new File(['{}'], 'ok.json', { type: 'application/json' })
        chooseFile(second)
        await nextTick()
        expect(emitted.filter((item) => item.event === 'selectFile').map((item) => item.file)).toEqual([first, second])
    })
})
