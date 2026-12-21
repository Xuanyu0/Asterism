/**
 * GraphFloatingWindow 的模态隔离测试：模态弹窗打开时浮空窗让出键盘与窗外指针。
 */

import { createApp, nextTick, ref, shallowRef } from 'vue'

import type { Ref } from 'vue'
import type { KnowledgeNodeData } from '@my-project/graph-engine'
import type { DraftNode } from '@/feature-tools/tools/toolbar/add_node/add_node'

import GraphFloatingWindow from './GraphFloatingWindow.vue'

const mocks = vi.hoisted(() => ({
    activeHandler: null as unknown,
    defaultHandler: null as unknown,
    close: vi.fn(),
    attachPopper: vi.fn(() => ({ update: vi.fn(), destroy: vi.fn() })),
}))

vi.mock('@/feature-tools/mediator', () => ({
    useToolMediator: () => ({
        get activeHandler() {
            return mocks.activeHandler
        },
        get defaultHandler() {
            return mocks.defaultHandler
        },
    }),
}))

vi.mock('@/composables/useFloatingWindow', () => ({
    useFloatingWindow: () => ({ close: mocks.close }),
}))

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => ({ attachPopper: mocks.attachPopper }),
}))

interface MountedWindow {
    draft: Ref<DraftNode | null>
    floating: Ref<KnowledgeNodeData | null>
    onConfirm: ReturnType<typeof vi.fn>
    onCancel: ReturnType<typeof vi.fn>
    updateDraftNode: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
    unmount(): void
}

function makeNode(label: string): KnowledgeNodeData {
    return {
        role: 'knowledge',
        id: 'node-1',
        graphId: 'graph-1',
        kind: 'real',
        label,
        summary: 'orig summary',
        degree: 0,
    }
}

function mountFloatingWindow(options: { draft?: DraftNode; floating?: KnowledgeNodeData }): MountedWindow {
    const draft = ref<DraftNode | null>(options.draft ?? null)
    const floating = shallowRef<KnowledgeNodeData | null>(options.floating ?? null)
    const onConfirm = vi.fn(async () => {})
    const onCancel = vi.fn()
    const updateDraftNode = vi.fn((patch: Partial<DraftNode>) => {
        if (draft.value) draft.value = { ...draft.value, ...patch }
    })
    const close = vi.fn()

    mocks.close = close
    mocks.attachPopper.mockClear()
    mocks.activeHandler = shallowRef({
        id: 'add-real-node',
        get draftNode() {
            return draft.value
        },
        updateDraftNode,
        onConfirmFloatingWindowEdit: onConfirm,
        onCancelFloatingWindowEdit: onCancel,
    })
    mocks.defaultHandler = {
        get floatingWindowData() {
            return floating.value
        },
    }

    const container = document.createElement('div')
    document.body.append(container)
    const app = createApp(GraphFloatingWindow)
    app.mount(container)

    return {
        draft,
        floating,
        onConfirm,
        onCancel,
        updateDraftNode,
        close,
        unmount: () => {
            app.unmount()
            container.remove()
        },
    }
}

function keydown(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
}

function pointerdown(button = 0): MouseEvent {
    return new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button })
}

function contextmenu(): MouseEvent {
    return new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
}

function appendModal(kind: 'role' | 'overlay'): HTMLElement {
    const modal = document.createElement('div')
    if (kind === 'role') {
        modal.setAttribute('role', 'dialog')
        modal.setAttribute('aria-modal', 'true')
        modal.setAttribute('tabindex', '-1')
    } else {
        modal.className = 'import-dialog-overlay'
    }
    document.body.append(modal)
    return modal
}

afterEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
})

describe('GraphFloatingWindow 模态隔离', () => {
    test('草稿窗与模态并存：Esc / Enter 不取消或确认，关闭模态后恢复', async () => {
        const mounted = mountFloatingWindow({
            draft: {
                nodeId: 'preview-1',
                kind: 'real',
                x: 100,
                y: 200,
                label: 'draft',
                summary: 'sum',
            },
        })
        const modal = appendModal('role')

        try {
            await nextTick()
            const textarea = document.querySelector<HTMLTextAreaElement>('.floating-window textarea')
            expect(textarea).not.toBeNull()

            let targetReached = 0
            modal.addEventListener('keydown', () => {
                targetReached += 1
            })
            textarea!.addEventListener('keydown', () => {
                targetReached += 1
            })

            const modalEscape = keydown('Escape')
            modal.dispatchEvent(modalEscape)
            expect(mounted.onCancel).not.toHaveBeenCalled()
            expect(modalEscape.defaultPrevented).toBe(false)
            expect(targetReached).toBe(1)

            const modalEnter = keydown('Enter')
            modal.dispatchEvent(modalEnter)
            expect(mounted.onConfirm).not.toHaveBeenCalled()
            expect(modalEnter.defaultPrevented).toBe(false)
            expect(targetReached).toBe(2)

            // 焦点仍在草稿输入框时，模态打开也应由文档级守卫暂停浮空窗按键
            const textareaEnter = keydown('Enter')
            textarea!.dispatchEvent(textareaEnter)
            expect(mounted.onConfirm).not.toHaveBeenCalled()
            expect(textareaEnter.defaultPrevented).toBe(false)
            expect(targetReached).toBe(3)

            modal.remove()

            const escapeAfter = keydown('Escape')
            textarea!.dispatchEvent(escapeAfter)
            expect(mounted.onCancel).toHaveBeenCalledTimes(1)
            expect(escapeAfter.defaultPrevented).toBe(true)

            const enterAfter = keydown('Enter')
            textarea!.dispatchEvent(enterAfter)
            expect(mounted.onConfirm).toHaveBeenCalledWith('draft', 'sum')
            expect(enterAfter.defaultPrevented).toBe(true)
        } finally {
            modal.remove()
            mounted.unmount()
        }
    })

    test('编辑窗与模态并存：窗外 pointerdown / contextmenu 不保存或取消，关闭模态后恢复', async () => {
        const mounted = mountFloatingWindow({ floating: makeNode('Original') })
        const modal = appendModal('overlay')

        try {
            await nextTick()
            const textarea = document.querySelector<HTMLTextAreaElement>('.floating-window textarea')
            expect(textarea).not.toBeNull()
            textarea!.value = 'edited'
            textarea!.dispatchEvent(new Event('input', { bubbles: true }))
            await nextTick()

            let targetReached = 0
            modal.addEventListener('pointerdown', () => {
                targetReached += 1
            })
            modal.addEventListener('contextmenu', () => {
                targetReached += 1
            })

            const modalDown = pointerdown(0)
            modal.dispatchEvent(modalDown)
            expect(mounted.onConfirm).not.toHaveBeenCalled()
            expect(mounted.close).not.toHaveBeenCalled()
            expect(modalDown.defaultPrevented).toBe(false)
            expect(targetReached).toBe(1)

            const modalMenu = contextmenu()
            modal.dispatchEvent(modalMenu)
            expect(mounted.onCancel).not.toHaveBeenCalled()
            expect(modalMenu.defaultPrevented).toBe(false)
            expect(targetReached).toBe(2)

            modal.remove()

            document.body.dispatchEvent(pointerdown(0))
            await new Promise((resolve) => setTimeout(resolve, 0))
            expect(mounted.onConfirm).toHaveBeenCalledWith('edited', 'orig summary')

            const menuAfter = contextmenu()
            document.body.dispatchEvent(menuAfter)
            expect(mounted.onCancel).toHaveBeenCalledTimes(1)
            expect(menuAfter.defaultPrevented).toBe(true)
        } finally {
            modal.remove()
            mounted.unmount()
        }
    })
})
