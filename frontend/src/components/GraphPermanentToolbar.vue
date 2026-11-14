<template>
    <!-- 常驻操作栏（视口下边缘中央）：主工具与删除 / 移动分成两个胶囊 -->
    <div class="permanent-toolbar absolute bottom-4 left-1/2 z-999 flex -translate-x-1/2 items-center gap-3">
        <div class="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-sm">
            <template v-for="(btn, index) in primaryButtons" v-bind:key="btn.id">
                <span v-if="isGroupStart(primaryButtons, index)" class="h-8 w-0.5 bg-slate-100"></span>
                <button
                    class="cursor-pointer rounded-full border border-slate-300 bg-white px-2 py-2 text-xs whitespace-nowrap transition-all duration-150 hover:-translate-y-px hover:bg-blue-50 hover:shadow-sm data-active:border-blue-500 data-active:bg-blue-200"
                    v-bind:data-active="activeToolId === btn.id ? '' : undefined"
                    v-bind:title="btn.label"
                    v-on:click="activateTool(btn, $event)"
                >
                    <component v-bind:is="btn.icon" class="pointer-events-none size-5" />
                </button>
            </template>
        </div>

        <div class="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-sm">
            <button
                v-for="btn in secondaryButtons"
                v-bind:key="btn.id"
                class="cursor-pointer rounded-full border border-slate-300 bg-white px-2 py-2 text-xs whitespace-nowrap transition-all duration-150 hover:-translate-y-px hover:bg-blue-50 hover:shadow-sm data-active:border-blue-500 data-active:bg-blue-200"
                v-bind:data-active="activeToolId === btn.id ? '' : undefined"
                v-bind:title="btn.label"
                v-on:click="activateTool(btn, $event)"
            >
                <component v-bind:is="btn.icon" class="pointer-events-none size-5" />
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 图谱常驻操作栏：从工具栏配置读取按钮，按分组渲染成主副两个胶囊。
 *
 * @remarks
 * 按钮定义读自 “工具栏配置” 的只读 Map，按 group 分成主胶囊（节点 / 实边 / 虚边）与副胶囊（删除 / 移动）；
 * 激活与取消经中介者转发。认知工具不经本组件，故不会出现在工具栏。
 */

import { computed, type Component } from 'vue'

import { toolbarConfig } from '@/feature-tools/tools/toolbar/config'
import { useToolMediator } from '@/feature-tools/mediator'

import type { ToolGroup, ToolId } from '@/feature-tools/types'

/** 渲染用的按钮视图模型：id 来自 Map 的键，其余字段来自注册项。 */
interface ToolbarButton {
    id: ToolId
    group: ToolGroup
    icon: Component
    label: string
}

const mediator = useToolMediator()

const activeToolId = computed(() => mediator.activeToolId.value)

const buttons: ToolbarButton[] = [...toolbarConfig.entries()]
    .filter(([, entry]) => entry.visible !== false)
    .map(([id, entry]) => ({
        id,
        group: entry.group,
        icon: entry.icon,
        label: entry.label,
    }))

/** 主胶囊：节点、实边、虚边。 */
const primaryButtons = buttons.filter((btn) => btn.group !== 'otherTool')
/** 副胶囊：删除与移动。 */
const secondaryButtons = buttons.filter((btn) => btn.group === 'otherTool')

// ── 工具激活/取消 ──

/**
 * 激活或取消该按钮对应的工具。
 *
 * @remarks
 * 点完把焦点还给页面：焦点留在按钮上时，Space / Enter 会被浏览器解释成 “再点一次”，
 * Alt 的默认行为也会绕过键盘守卫。
 */
function activateTool(btn: ToolbarButton, event: MouseEvent): void {
    if (activeToolId.value === btn.id) {
        mediator.deactivate()
    } else {
        mediator.activate(btn.id)
    }

    ;(event.currentTarget as HTMLElement | null)?.blur()
}

// ── 组边界判定（私有辅助）──

/**
 * 判断按钮是否为其分组的第一个元素（即组边界，渲染层需在其前插入分隔线）。
 *
 * @param buttons - 按钮所在的胶囊数组
 * @param index - 按钮在该数组中的下标（由 v-for 传入）
 */
function isGroupStart(buttons: readonly ToolbarButton[], index: number): boolean {
    if (index === 0) return false
    return buttons[index - 1]!.group !== buttons[index]!.group
}
</script>
