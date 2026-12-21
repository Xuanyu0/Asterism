/**
 * GraphNavigationCard 的文档级快捷键测试：模态弹窗打开期间让出 Ctrl+K / Escape。
 *
 * @remarks
 * 只挂载编排器本体，子组件与导航用例用最小替身，验证监听挂在文档上时的实际行为。
 */

import { createApp, nextTick } from 'vue'

import GraphNavigationCard from './GraphNavigationCard.vue'

vi.mock('@/components/navigation-card/Dock.vue', () => ({
    default: { name: 'DockStub', render: () => null },
}))

vi.mock('@/components/navigation-card/NavigationPanel.vue', async () => {
    const { defineComponent, h } = await import('vue')
    return {
        default: defineComponent({
            name: 'NavigationPanelStub',
            render: () => h('div', { class: 'navigation-panel-stub' }),
        }),
    }
})

vi.mock('@/components/navigation-card/SearchPanel.vue', async () => {
    const { defineComponent, h } = await import('vue')
    return {
        default: defineComponent({
            name: 'SearchPanelStub',
            render: () => h('div', { class: 'search-panel-stub' }),
        }),
    }
})

vi.mock('@/graph/use-case/useNavigation', async () => {
    const { ref } = await import('vue')
    return {
        useNavigation: () => ({
            breadcrumb: ref([{ graphId: 'root', title: '根图谱', isCurrent: true }]),
            currentRootId: ref('root'),
            isAtRoot: ref(true),
            parentGraphId: ref(null),
            hasCurrentGraph: ref(true),
            goToGraph: vi.fn(async () => true),
        }),
    }
})

vi.mock('@/feature-tools/mediator', () => ({
    useToolMediator: () => ({ deactivate: vi.fn() }),
}))

vi.mock('@/persistence', () => ({
    loadNavCardPosition: () => null,
    saveNavCardPosition: () => ({ ok: true }),
}))

function keydown(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
}

function mountCard(): { unmount(): void; container: HTMLElement } {
    const container = document.createElement('div')
    document.body.append(container)
    const app = createApp(GraphNavigationCard)
    app.mount(container)
    return {
        container,
        unmount: () => {
            app.unmount()
            container.remove()
        },
    }
}

function appendModal(): HTMLElement {
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('tabindex', '-1')
    document.body.append(dialog)
    return dialog
}

function removeAllModals(): void {
    for (const modal of document.querySelectorAll('[role="dialog"]')) {
        modal.remove()
    }
}

async function waitForGone(selector: string): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (document.querySelector(selector) === null) return
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
}

describe('GraphNavigationCard 模态快捷键隔离', () => {
    test('模态弹窗打开期间 Ctrl+K 不切换搜索面板（焦点在弹窗内或弹窗外均成立）', async () => {
        const mounted = mountCard()
        const dialog = appendModal()

        try {
            const blockedCtrlK = keydown('k', { ctrlKey: true })
            dialog.dispatchEvent(blockedCtrlK)
            await nextTick()
            expect(blockedCtrlK.defaultPrevented).toBe(false)
            expect(document.querySelector('.search-panel-stub')).toBeNull()

            // 焦点不在对话框上，只要模态仍打开也暂停导航快捷键
            const outsideCtrlK = keydown('k', { ctrlKey: true })
            document.body.dispatchEvent(outsideCtrlK)
            await nextTick()
            expect(outsideCtrlK.defaultPrevented).toBe(false)
            expect(document.querySelector('.search-panel-stub')).toBeNull()
        } finally {
            removeAllModals()
            mounted.unmount()
        }
    })

    test('关闭模态弹窗后 Ctrl+K 与 Escape 恢复正常', async () => {
        const mounted = mountCard()
        const dialog = appendModal()

        try {
            document.body.dispatchEvent(keydown('k', { ctrlKey: true }))
            await nextTick()
            expect(document.querySelector('.search-panel-stub')).toBeNull()

            dialog.remove()
            const openSearch = keydown('k', { ctrlKey: true })
            document.body.dispatchEvent(openSearch)
            await nextTick()
            expect(openSearch.defaultPrevented).toBe(true)
            expect(document.querySelector('.search-panel-stub')).not.toBeNull()

            // 模态打开时 Escape 不关闭搜索面板
            const modal = appendModal()
            modal.dispatchEvent(keydown('Escape'))
            await nextTick()
            expect(document.querySelector('.search-panel-stub')).not.toBeNull()
            modal.remove()

            // 模态关闭后 Escape 恢复关闭面板
            document.body.dispatchEvent(keydown('Escape'))
            await waitForGone('.search-panel-stub')
            expect(document.querySelector('.search-panel-stub')).toBeNull()
        } finally {
            removeAllModals()
            mounted.unmount()
        }
    })
})
