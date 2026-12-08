<template>
    <div class="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-sm">
        <button
            v-for="btn in buttons"
            v-bind:key="btn.id"
            class="cursor-pointer rounded-full border border-slate-300 bg-white px-2 py-2 text-xs whitespace-nowrap transition-all duration-150 hover:-translate-y-px hover:bg-blue-50 hover:shadow-sm data-active:border-blue-500 data-active:bg-blue-200"
            v-bind:data-active="activeToolId === btn.id ? '' : undefined"
            v-bind:title="btn.label"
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
</script>
