<template>
    <div class="flex items-center gap-2 rounded-xl bg-white px-2 py-1.5 shadow-md">
        <button
            v-for="btn in buttons"
            v-bind:key="btn.id"
            class="cursor-pointer rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs whitespace-nowrap shadow-sm transition-all duration-150 hover:bg-blue-100 hover:shadow-sm data-active:translate-y-px data-active:border-blue-200 data-active:bg-blue-200 data-active:shadow-xs"
            v-bind:data-active="activeToolId === btn.id ? '' : undefined"
            v-bind:title="titleOf(btn)"
            v-on:click="onClick(btn, $event)"
        >
            <component v-bind:is="btn.icon" class="pointer-events-none size-5" />
        </button>
    </div>
</template>

<script setup lang="ts">
/**
 * 固定工具栏：删除与移动两个固定工具。
 *
 * @remarks
 * 只负责渲染与派发激活意图；工具状态的归属在根组件 Toolbar。
 */

import type { ToolId } from '@/feature-tools/types'

import type { ToolbarButton } from './types'

defineProps<{
    buttons: ToolbarButton[]
    activeToolId: ToolId | null
}>()

const emits = defineEmits<{
    activate: [id: ToolId]
}>()

function onClick(btn: ToolbarButton, event: MouseEvent): void {
    emits('activate', btn.id)
    ;(event.currentTarget as HTMLElement | null)?.blur()
}

/** 固定工具的快捷键提示。 */
const SHORTCUT_HINTS: Partial<Record<ToolId, string>> = {
    delete: 'D',
    move: 'V',
}

/** 按钮标题：有快捷键提示时追加在括号里。 */
function titleOf(btn: ToolbarButton): string {
    const key = SHORTCUT_HINTS[btn.id]
    return key ? `${btn.label}（${key}）` : btn.label
}
</script>
