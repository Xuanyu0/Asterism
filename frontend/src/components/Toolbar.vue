<template>
    <!-- 常驻操作栏（视口下边缘中央）：模式工具栏居中，固定工具栏挂在其右侧 -->
    <div class="permanent-toolbar absolute bottom-4 left-1/2 z-999 -translate-x-1/2">
        <ModeToolbar v-bind:buttons="modeButtons" v-bind:active-tool-id="activeToolId" v-on:activate="activateTool" />
        <FixedToolbar
            class="absolute top-0 left-full ml-6"
            v-bind:buttons="fixedButtons"
            v-bind:active-tool-id="activeToolId"
            v-on:activate="activateTool"
        />
    </div>
</template>

<script setup lang="ts">
/**
 * 图谱常驻操作栏：从工具栏配置读取按钮，分成模式工具栏与固定工具栏两个胶囊。
 *
 * @remarks
 * 1. 按钮定义读自 toolbarConfig 的只读 Map，按 group 分成模式组与固定组。
 * 2. 认知工具不经本组件，故不会出现在工具栏。
 * 3. 本组件持有工具激活状态与切换逻辑，子组件只渲染并派发激活意图。
 */

import { computed } from 'vue'

import { toolbarConfig } from '@/feature-tools/tools/toolbar/config'
import { MODE_TOOL_SHORTCUT_KEYS, toggleTool } from '@/feature-tools/tools/toolbar/toggle_tool'
import { useToolMediator } from '@/feature-tools/mediator'

import type { ToolId } from '@/feature-tools/types'
import type { ToolbarButton } from './toolbar/types'

import FixedToolbar from './toolbar/FixedToolbar.vue'
import ModeToolbar from './toolbar/ModeToolbar.vue'

const mediator = useToolMediator()

const activeToolId = computed(() => mediator.activeToolId.value)

const visibleEntries = [...toolbarConfig.entries()].filter(([, entry]) => entry.visible !== false)

/** 模式按钮在模式工具栏中的位置：数字键按位置绑定，不读工具 id。 */
const modeIndexById = new Map<ToolId, number>()
let modeIndex = 0
for (const [id, entry] of visibleEntries) {
    if (entry.toolbar === 'mode') {
        modeIndexById.set(id, modeIndex)
        modeIndex += 1
    }
}

const buttons: ToolbarButton[] = visibleEntries.map(([id, entry]) => {
    const shortcut =
        entry.shortcut ?? (entry.toolbar === 'mode' ? MODE_TOOL_SHORTCUT_KEYS[modeIndexById.get(id)!] : undefined)

    return {
        id,
        toolbar: entry.toolbar,
        group: entry.group,
        icon: entry.icon,
        label: entry.label,
        shortcut,
    }
})

/** 模式工具栏：随当前操作模式变化，目前是实线组与虚线组。 */
const modeButtons = buttons.filter((btn) => btn.toolbar === 'mode')
/** 固定工具栏：删除与移动，不随模式变化。 */
const fixedButtons = buttons.filter((btn) => btn.toolbar === 'fixed')

/**
 * 激活或取消该按钮对应的工具。
 *
 * @remarks
 * 点完把焦点还给页面：焦点留在按钮上时，Space / Enter 会被浏览器解释成 "再点一次"，
 * Alt 的默认行为也会绕过键盘守卫。
 */
function activateTool(id: ToolId): void {
    toggleTool(id)
}
</script>
