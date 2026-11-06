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
                    <component v-bind:is="btn.icon" class="pointer-events-none size-5" v-bind:class="btn.iconClass" />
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
                <component v-bind:is="btn.icon" class="pointer-events-none size-5" v-bind:class="btn.iconClass" />
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 功能：
 *
 *     图谱常驻操作栏（视口下边缘中央）。
 *
 * 总体结构：
 *
 *     按钮定义从 tools/toolbar/config 读取，按分组渲染成两个胶囊：
 *     主胶囊包含节点、实边、虚边三组，组间画分隔线；副胶囊只含删除与移动。
 *     激活 / 取消通过 tools/tool_mediator 转发。
 */

import { computed, onMounted } from 'vue'

import { toolbarConfig } from '@/feature-tools/tools/toolbar/config'
import { useToolMediator } from '@/feature-tools/mediator'

import type { ToolConfig } from '@/feature-tools/types'

const mediator = useToolMediator()

const activeToolId = computed(() => mediator.activeToolId.value)

/** 主胶囊：节点、实边、虚边。 */
const primaryButtons = toolbarConfig.filter((btn) => btn.group !== 'otherTool')
/** 副胶囊：删除与移动。 */
const secondaryButtons = toolbarConfig.filter((btn) => btn.group === 'otherTool')

// ── 注册所有处理器 ──

onMounted(() => {
    for (const config of toolbarConfig) {
        mediator.register(config.id, config.useTool())
    }
})

// ── 工具激活/取消 ──

/**
 * 功能：
 *
 *     激活或取消该按钮对应的工具。
 *
 * 规则：
 *
 *     点完把焦点还给页面：焦点留在按钮上时，Space / Enter 会被浏览器解释成「再点一次」，
 *     Alt 的默认行为也会绕过键盘守卫。
 */
function activateTool(btn: ToolConfig, event: MouseEvent): void {
    if (activeToolId.value === btn.id) {
        mediator.deactivate()
    } else {
        mediator.activate(btn.id)
    }

    ;(event.currentTarget as HTMLElement | null)?.blur()
}

// ── 组边界判定（私有辅助）──

/**
 * 功能：
 *
 *     判断按钮是否为其分组的第一个元素（即组边界，渲染层需在其前插入分隔线）。
 *
 * 参数：
 *
 *     buttons — 按钮所在的胶囊数组
 *     index — 按钮在该数组中的下标（由 v-for 传入）
 *
 * 注意：
 *
 *     仅在 index > 0 时才访问前驱元素，避免越界读取。
 */
function isGroupStart(buttons: readonly ToolConfig[], index: number): boolean {
    if (index === 0) return false
    return buttons[index - 1]!.group !== buttons[index]!.group
}
</script>
