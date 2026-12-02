/**
 * 浮空窗状态的模块级单例：持有 default 工具交互会话中的浮空窗展示数据。
 *
 * @remarks
 * 点窗外保存、键盘确认 / 取消由浮空窗组件承担，本模块只持有展示数据。
 * 调用契约：
 * 1. 无前置初始化（close 内部经操作用例层清校验）。
 * 2. 后续调用返回同一实例。
 */

import { shallowRef, type Ref } from 'vue'

import type { NodeData, EdgeData } from '@my-project/graph-engine'

import { useGraphOperation } from '@/graph/use-case/useGraphOperation'

/** useFloatingWindow 返回的浮空窗单例 API。 */
interface FloatingWindowAPI {
    /** 当前浮空窗展示数据。null 表示无浮空窗。 */
    floatingData: Ref<NodeData | EdgeData | null>

    /**
     * 写入浮空窗展示数据。
     *
     * @param data - 要展示的节点或边数据
     */
    open(data: NodeData | EdgeData): void

    /**
     * 关闭浮空窗：置空展示数据，并清空画布级校验结果。
     *
     * @remarks
     * 调用契约：置空是幂等的，无浮空窗时调用同样安全；
     * 但清校验是真实副作用。
     */
    close(): void

    /**
     * 仅当浮空窗仍展示该实体时才关闭。
     *
     * @remarks
     * 供提交收尾使用：提交是异步的，期间用户可能已切到另一个元素，
     * 此时无条件关闭会把新窗一起关掉。
     *
     * @param id - 提交时所针对的实体 id
     */
    closeIfCurrent(id: string): void
}

let singleton: FloatingWindowAPI | null = null

/**
 * 取浮空窗模块级单例（懒创建）。
 *
 * @remarks
 * 调用契约：无前置初始化（close 内部经操作用例层清校验），后续调用返回同一实例。
 */
export function useFloatingWindow(): FloatingWindowAPI {
    if (!singleton) {
        singleton = createFloatingWindow()
    }
    return singleton
}

function createFloatingWindow(): FloatingWindowAPI {
    // shallowRef 保持 raw：浮空窗数据源自 graphView（shallowReactive 下已 raw），
    // 避免 ref 深代理重新包装，default_tool 提交时无需 toRaw 解包
    const floatingData = shallowRef<NodeData | EdgeData | null>(null)

    function open(data: NodeData | EdgeData): void {
        floatingData.value = data
    }

    function close(): void {
        useGraphOperation().clearValidationResult()

        floatingData.value = null
    }

    function closeIfCurrent(id: string): void {
        if (floatingData.value?.id !== id) return

        close()
    }

    return {
        floatingData,
        open,
        close,
        closeIfCurrent,
    }
}
