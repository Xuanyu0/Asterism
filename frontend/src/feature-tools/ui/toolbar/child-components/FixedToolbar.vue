<template>
    <div class="group flex items-center gap-2 rounded-xl bg-white px-2 py-1.5 shadow-md">
        <div v-for="btn in buttons" v-bind:key="btn.id" class="relative">
            <button
                class="cursor-pointer rounded-xl border border-slate-200 bg-white px-1.5 py-1.5 text-xs whitespace-nowrap shadow-sm transition-all duration-150 hover:bg-blue-100 hover:shadow-sm data-active:translate-y-px data-active:border-blue-200 data-active:bg-blue-200 data-active:shadow-xs"
                v-bind:data-active="activeToolId === btn.id ? '' : undefined"
                v-bind:title="btn.label"
                v-on:click="onClick(btn, $event)"
            >
                <component v-bind:is="btn.icon" class="pointer-events-none size-6" />
            </button>
            <!-- 快捷键提示：悬停整条工具栏时浮现，位于按钮中心垂直下方 -->
            <kbd
                v-if="btn.shortcut"
                aria-hidden="true"
                class="pointer-events-none absolute top-[calc(100%+0.5rem)] left-1/2 -translate-x-1/2 font-sans text-[10px] leading-none font-bold text-slate-400 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
            >
                {{ btn.shortcut }}
            </kbd>
        </div>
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

import type { ToolbarButton } from '../types'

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
