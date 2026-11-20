/**
 * 常驻工具栏的按钮注册表：以工具 id 为键，条目内惰性声明绑定表。
 *
 * @remarks
 * Map 的迭代顺序即按钮显示顺序；键即工具 id，条目内不再重复 id。
 * 每个条目由 `tool()` 取懒单例、`bindings()` 构建完整表，表内命令直接调用对应工具的懒单例。
 * 绑定表保持 “一条一行”，本文件因此不受 prettier 格式化（见根 `.prettierignore`）。
 */

import { PlusCircleIcon, ArrowRightIcon, MinusIcon, TrashIcon, ArrowsPointingInIcon, ArrowsPointingOutIcon } from '@heroicons/vue/24/outline'

import VirtualNodeIcon from '@/assets/icon-virtual-node.svg?component'
import VirtualDirectedIcon from '@/assets/icon-virtual-directed.svg?component'
import VirtualUndirectedIcon from '@/assets/icon-virtual-undirected.svg?component'

import { onHover, onMove, onPointer } from '@/input/binding_builders'
import { TOP_TOOL } from '../../types'
import { useAddNodeTool } from './add_node/add_node'
import { useAddEdgeTool } from './add_edge/add_edge'
import { useDeleteTool } from './delete/delete'
import { useFoldTool } from './fold/fold'
import { useMoveNodeTool } from './move_node/move_node'

import type { Binding } from '@/input/types'
import type { ToolId, ToolbarEntry } from '../../types'

export const toolbarConfig: ReadonlyMap<ToolId, ToolbarEntry> = new Map<ToolId, ToolbarEntry>([
    // ── 节点组 ──
    ['add-real-node', {
        group: 'node',
        icon: PlusCircleIcon,
        label: '添加实节点',
        handler: () => useAddNodeTool('real'),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 空白单击：在指针处定格草稿
                onPointer('left', 'click', { hitKind: 'unknown', run: (data) => useAddNodeTool('real').freezeDraftAtPointer(data) }),
                // 移动：没有草稿时刷新光标下的占位预览
                onMove({ run: (data) => useAddNodeTool('real').previewDraftAtPointer(data) }),
            ]],
        ]),
    }],
    ['add-virtual-node', {
        group: 'node',
        icon: VirtualNodeIcon,
        label: '添加虚节点',
        handler: () => useAddNodeTool('virtual'),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 空白单击：在指针处定格草稿
                onPointer('left', 'click', { hitKind: 'unknown', run: (data) => useAddNodeTool('virtual').freezeDraftAtPointer(data) }),
                // 移动：没有草稿时刷新光标下的占位预览
                onMove({ run: (data) => useAddNodeTool('virtual').previewDraftAtPointer(data) }),
            ]],
        ]),
    }],
    // ── 边组 ──
    ['add-real-directed-edge', {
        group: 'edgeReal',
        icon: ArrowRightIcon,
        label: '添加有向实边',
        handler: () => useAddEdgeTool('real', 'directed'),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：选为端点，等下一次单击连边
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useAddEdgeTool('real', 'directed').selectEndpointAtPointer(data) }),
                // 悬停节点：预览到该节点的边
                onHover({ hitKind: 'node', run: (data) => useAddEdgeTool('real', 'directed').previewTarget(data) }),
                // 悬停边：清空预览，恢复真实图
                onHover({ hitKind: 'edge', run: () => useAddEdgeTool('real', 'directed').clearHoverPreview() }),
                // 悬停空白：清空预览，恢复真实图
                onHover({ hitKind: 'unknown', run: () => useAddEdgeTool('real', 'directed').clearHoverPreview() }),
            ]],
        ]),
    }],
    ['add-real-undirected-edge', {
        group: 'edgeReal',
        icon: MinusIcon,
        label: '添加无向实边',
        handler: () => useAddEdgeTool('real', 'undirected'),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：选为端点，等下一次单击连边
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useAddEdgeTool('real', 'undirected').selectEndpointAtPointer(data) }),
                // 悬停节点：预览到该节点的边
                onHover({ hitKind: 'node', run: (data) => useAddEdgeTool('real', 'undirected').previewTarget(data) }),
                // 悬停边：清空预览，恢复真实图
                onHover({ hitKind: 'edge', run: () => useAddEdgeTool('real', 'undirected').clearHoverPreview() }),
                // 悬停空白：清空预览，恢复真实图
                onHover({ hitKind: 'unknown', run: () => useAddEdgeTool('real', 'undirected').clearHoverPreview() }),
            ]],
        ]),
    }],
    ['add-virtual-directed-edge', {
        group: 'edgeVirtual',
        icon: VirtualDirectedIcon,
        label: '添加有向虚边',
        handler: () => useAddEdgeTool('virtual', 'directed'),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：选为端点，等下一次单击连边
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useAddEdgeTool('virtual', 'directed').selectEndpointAtPointer(data) }),
                // 悬停节点：预览到该节点的边
                onHover({ hitKind: 'node', run: (data) => useAddEdgeTool('virtual', 'directed').previewTarget(data) }),
                // 悬停边：清空预览，恢复真实图
                onHover({ hitKind: 'edge', run: () => useAddEdgeTool('virtual', 'directed').clearHoverPreview() }),
                // 悬停空白：清空预览，恢复真实图
                onHover({ hitKind: 'unknown', run: () => useAddEdgeTool('virtual', 'directed').clearHoverPreview() }),
            ]],
        ]),
    }],
    ['add-virtual-undirected-edge', {
        group: 'edgeVirtual',
        icon: VirtualUndirectedIcon,
        label: '添加无向虚边',
        handler: () => useAddEdgeTool('virtual', 'undirected'),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：选为端点，等下一次单击连边
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useAddEdgeTool('virtual', 'undirected').selectEndpointAtPointer(data) }),
                // 悬停节点：预览到该节点的边
                onHover({ hitKind: 'node', run: (data) => useAddEdgeTool('virtual', 'undirected').previewTarget(data) }),
                // 悬停边：清空预览，恢复真实图
                onHover({ hitKind: 'edge', run: () => useAddEdgeTool('virtual', 'undirected').clearHoverPreview() }),
                // 悬停空白：清空预览，恢复真实图
                onHover({ hitKind: 'unknown', run: () => useAddEdgeTool('virtual', 'undirected').clearHoverPreview() }),
            ]],
        ]),
    }],
    // ── 工具组 ──
    ['delete', {
        group: 'otherTool',
        icon: TrashIcon,
        label: '删除',
        handler: () => useDeleteTool(),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：标记待删，再点同一节点才删除
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useDeleteTool().selectNodeAtPointer(data) }),
                // 边单击：标记待删，再点同一边才删除
                onPointer('left', 'click', { hitKind: 'edge', run: (data) => useDeleteTool().selectEdgeAtPointer(data) }),
            ]],
        ]),
    }],
    ['move', {
        group: 'otherTool',
        icon: ArrowsPointingOutIcon,
        label: '移动节点',
        handler: () => useMoveNodeTool(),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 任意按下：命中节点则拾取并进入 picked 子工具；提示符号表明当前工具的手势
                onPointer('left', 'press', { ui: { hint: { glyph: '?' } }, run: (data) => useMoveNodeTool().pickAtPointer(data) }),
            ]],
            ['picked', [
                // 任意按下：尝试放置，失败时保留拾取
                onPointer('left', 'press', { run: () => useMoveNodeTool().placeAttempt() }),
                // 移动：跟随指针刷新预览
                onMove({ run: (data) => useMoveNodeTool().followPicked(data) }),
            ]],
        ]),
    }],
    // 折叠工具：入口刻意隐藏（visible: false），工具与绑定表保留，去掉该标记即可恢复
    ['fold', {
        visible: false,
        group: 'node',
        icon: ArrowsPointingInIcon,
        label: '折叠节点',
        handler: () => useFoldTool(),
        bindings: () => new Map<string, readonly Binding[]>([
            [TOP_TOOL, [
                // 节点单击：折叠或展开该节点的子图
                onPointer('left', 'click', { hitKind: 'node', run: (data) => useFoldTool().toggleFoldAtPointer(data) }),
            ]],
        ]),
    }],
])
