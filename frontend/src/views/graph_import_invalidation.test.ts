/**
 * graph_import_invalidation.test.ts
 *
 * 功能：
 *     Graph.vue 同 ID 导入后旧修订工具状态失效的集成测试（R04）。
 *     覆盖外部注册表替换递增修订号后：活动工具回 default、浮空窗关闭、工具草稿清理；
 *     并验证普通提交不递增修订号、不误停用工具。
 *
 * 规则：
 *     1. 渲染层、输入接线、投影与子组件以最小替身替换，只验证装配层监听与工具状态联动。
 *     2. 真实使用 store / lifecycle / import / mediator / floatingWindow，工具用可控假 handler 观察 deactivate。
 */

import { createApp, type App } from 'vue'

import type { GraphData, GraphId, NodeId } from '@my-project/graph-engine'

import { commitGraphs, saveLastActiveRootId } from '@/persistence'
import * as graphMedium from '@/persistence/medium/indexed_db'
import * as viewMedium from '@/persistence/medium/local_storage'
import { resetGraphStoreForTests, useGraphStore } from '@/graph/graph_store'
import { useGraphImport } from '@/graph/use-case/import_graphs'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { createNode } from '@/dev/test_case_factory'
import { useFloatingWindow } from '@/composables/useFloatingWindow'
import { useToolMediator } from '@/feature-tools/mediator'
import { TOP_TOOL } from '@/feature-tools/types'

import type { ToolHandler, ToolId } from '@/feature-tools/types'

import Graph from './Graph.vue'

const mocks = vi.hoisted(() => {
    const renderer = {
        mount: vi.fn(),
        destroy: vi.fn(),
        syncFromGraphData: vi.fn(),
        declareStyles: vi.fn(),
        resolveHit: vi.fn(),
        toModelPosition: vi.fn((point: { x: number; y: number }) => point),
        toRenderedPosition: vi.fn((point: { x: number; y: number }) => point),
        centerOnElement: vi.fn(),
        resetView: vi.fn(),
        setNodePosition: vi.fn(),
        getZoom: vi.fn(() => 1),
        getZoomLimits: vi.fn(() => null),
        panBy: vi.fn(),
        zoomTo: vi.fn(),
        onViewportChange: vi.fn(() => () => {}),
    }
    return {
        renderer,
        inputMount: vi.fn(),
        inputDispose: vi.fn(),
        attachProjection: vi.fn(),
        releaseProjection: vi.fn(),
        createHintBadge: vi.fn(() => ({ dispose: vi.fn() })),
    }
})

vi.mock('@/cytoscape/useRenderer', () => ({
    useRenderer: () => mocks.renderer,
}))

vi.mock('@/views/input_wiring', () => ({
    useInputWiring: () => ({ mount: mocks.inputMount, dispose: mocks.inputDispose }),
}))

vi.mock('@/views/env_detect/render_hardware', () => ({
    detectRenderHardware: () => ({ renderer: '', shouldWarn: false }),
}))

vi.mock('@/feature-tools/graph_view_projection', () => ({
    attachGraphViewProjection: mocks.attachProjection,
    releaseGraphViewProjection: mocks.releaseProjection,
}))

vi.mock('@/feature-tools/tools/config', () => ({
    toolConfigs: new Map(),
}))

vi.mock('@/feature-tools/global_bindings_of_canvas', () => ({
    createGlobalBindingsOfCanvas: () => [],
}))

vi.mock('@/feature-tools/ui/binding-ui/hint/hint_badge', () => ({
    createHintBadge: mocks.createHintBadge,
}))

vi.mock('@/components/GraphFloatingWindow.vue', () => ({
    default: { name: 'GraphFloatingWindowStub', render: () => null },
}))

vi.mock('@/components/NotificationPanel.vue', () => ({
    default: { name: 'NotificationPanelStub', render: () => null },
}))

vi.mock('@/components/GraphNavigationCard.vue', () => ({
    default: { name: 'GraphNavigationCardStub', render: () => null },
}))

vi.mock('@/feature-tools/ui/toolbar/Toolbar.vue', () => ({
    default: { name: 'ToolbarStub', render: () => null },
}))

async function waitFor(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
        if (predicate()) return
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('等待条件超时')
}

describe('Graph 同 ID 导入使旧修订工具状态失效（R04）', () => {
    let app: App | null = null
    let container: HTMLDivElement

    beforeEach(async () => {
        resetGraphStoreForTests()
        viewMedium.resetMediumForTests()
        await graphMedium.resetMediumForTests()
        vi.clearAllMocks()
        container = document.createElement('div')
        document.body.appendChild(container)
    })

    afterEach(() => {
        app?.unmount()
        app = null
        container.remove()
        document.body.innerHTML = ''
        vi.restoreAllMocks()
    })

    test('同 ID 导入后活动工具回 default、浮窗关闭、草稿清理；普通提交不触发', async () => {
        const oldGraph: GraphData = {
            id: 'graph-r04' as GraphId,
            kind: 'root',
            title: '旧图标题',
            nodes: [createNode({ id: 'A' as NodeId, graphId: 'graph-r04' as GraphId, label: '旧节点 A' })],
            edges: [],
            cognitiveState: { foldedDependencies: [] },
        }
        await commitGraphs({ upserts: [oldGraph], deletes: [] })
        saveLastActiveRootId(oldGraph.id)

        app = createApp(Graph)
        app.mount(container)
        await waitFor(() => mocks.renderer.mount.mock.calls.length > 0)

        const store = useGraphStore()
        expect(store.graphView?.id).toBe('graph-r04')
        expect(store.graphRegistryRevision).toBe(1)

        const mediator = useToolMediator()
        const fakeToolState = { active: false, draft: 'draft' as string | null, deactivateCalls: 0 }
        const fakeHandler: ToolHandler = {
            id: 'fake-tool' as ToolId,
            get isActive() {
                return fakeToolState.active
            },
            activate() {
                fakeToolState.active = true
            },
            deactivate() {
                fakeToolState.deactivateCalls += 1
                fakeToolState.active = false
                fakeToolState.draft = null
            },
            subTool: () => null,
            cursorClass: null,
            notification: null,
        }
        mediator.register('fake-tool' as ToolId, {
            handler: () => fakeHandler,
            bindings: () => new Map([[TOP_TOOL, []]]),
        })
        mediator.activate('fake-tool')
        const floatingWindow = useFloatingWindow()
        floatingWindow.open(store.graphView!.nodes[0]!)
        expect(mediator.activeToolId.value).toBe('fake-tool')
        expect(floatingWindow.floatingData.value).not.toBeNull()

        const importedGraph: GraphData = {
            ...oldGraph,
            title: 'Imported',
            nodes: [createNode({ id: 'Z' as NodeId, graphId: oldGraph.id, label: '新节点 Z' })],
        }
        const file = new File([JSON.stringify({ format: 1, graphs: [importedGraph] })], 'r04.json', {
            type: 'application/json',
        })

        expect(await useGraphImport().importGraphTree(file)).toEqual({ ok: true })

        expect(store.graphView?.title).toBe('Imported')
        expect(store.graphView?.nodes.map((node) => node.id)).toEqual(['Z'])
        expect(store.graphRegistryRevision).toBe(2)
        expect(mediator.activeToolId.value).toBe('default')
        expect(fakeToolState.active).toBe(false)
        expect(fakeToolState.deactivateCalls).toBe(1)
        expect(fakeToolState.draft).toBeNull()
        expect(floatingWindow.floatingData.value).toBeNull()

        // 普通提交：不递增修订号，也不停用工具或关闭浮空窗
        mediator.activate('fake-tool')
        fakeToolState.draft = 'draft-after-import'
        floatingWindow.open(store.graphView!.nodes[0]!)
        const validation = await useGraphOperation().commitToCurrentGraph([
            {
                type: 'add_node',
                node: createNode({
                    id: 'ordinary' as NodeId,
                    graphId: oldGraph.id,
                    label: '普通节点',
                }),
            },
        ])
        expect(validation.valid).toBe(true)
        expect(store.graphRegistryRevision).toBe(2)
        expect(mediator.activeToolId.value).toBe('fake-tool')
        expect(fakeToolState.draft).toBe('draft-after-import')
        expect(floatingWindow.floatingData.value).not.toBeNull()
    })
})
