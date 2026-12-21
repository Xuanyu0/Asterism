/**
 * popper 锚定模块：给定元素 id 与内容元素，把内容锚定到目标右侧并跟随目标位移与画布平移缩放实时更新。
 *
 * @remarks
 * 基于 cytoscape-popper（v4，注册必须传 factory）与 @floating-ui/dom。是通用锚定 API，
 * 供 GraphNodeWindow 与未来操作日志侧边栏详情浮卡复用。
 */

import cytoscape from 'cytoscape'
import cytoscapePopper from 'cytoscape-popper'
import { computePosition } from '@floating-ui/dom'

import type { Middleware, Placement, Strategy } from '@floating-ui/dom'
import type { Core } from 'cytoscape'

/**
 * 锚定句柄：update 重算锚定位置，destroy 解绑全部事件并清理 popper。
 */
export interface PopperAnchorHandle {
    update(): void
    destroy(): void
}

/**
 * attachElementPopper 的扩展选项，透传给 floating-ui computePosition。
 *
 * @remarks
 * 各字段的缺省值及理由：
 * - placement 'right'：目标右侧。验收契约来自设计文档 08-拼接式UI.md“永远显示在被操作对象右侧”。
 * - strategy 'fixed'：相对视口定位。absolute 会让超出视口的浮窗撑大文档、触发滚动条。
 * - 不注入默认 middleware：flip/shift 会在视口空间不足时把浮窗翻转到目标左侧，
 *   违背“永远在右侧”契约，故不加。视口边缘溢出的取舍见设计文档。
 *
 * 显式传入的选项优先：工厂内 ...options 在默认值之后展开。
 */
export interface PopperAnchorOptions {
    placement?: Placement
    strategy?: Strategy
    middleware?: Middleware[]
}

/** cytoscape-popper 传给 factory 的引用对象：仅保证 getBoundingClientRect 可用。 */
type PopperRef = Pick<Element, 'getBoundingClientRect'>

/**
 * 注册 cytoscape-popper 扩展。
 *
 * @remarks
 * cytoscape-popper v4 必须在 use 时传入 popper factory。调用契约：
 * - 幂等：重复调用不抛错（cytoscape 重复注册同名扩展为覆盖写）
 * - 必须在任意 ele.popper() 调用前完成注册（useRenderer 顶层调用）
 */
export function registerPopperExtension(): void {
    cytoscape.use(cytoscapePopper(popperFactory))
}

/**
 * 把 floating-ui 的定位计算与坐标写入封装成可重复调用、可销毁的句柄，
 * 作为注入到 cytoscape-popper 的定位引擎实现。
 *
 * @remarks
 * 创建即定位一次；目标位移 / 画布平移缩放后由调用方调 update() 重算。
 * 异步定位只写最新一次请求的结果；destroy 后丢弃未完成的异步写入。
 *
 * @param ref - 锚点引用对象（cytoscape-popper 注入，getBoundingClientRect 返回当前渲染包围盒）
 * @param content - 被锚定的内容元素
 * @param options - 透传给 computePosition 的选项；placement 缺省 'right'（目标右侧，
 *                  不注入默认 middleware：flip/shift 会把浮窗翻到左侧，违背"永远在右侧"）
 * @returns 可重算并清理的定位句柄
 */
export function popperFactory(ref: PopperRef, content: HTMLElement, options?: PopperAnchorOptions): PopperAnchorHandle {
    let latestRequestId = 0
    let destroyed = false

    const update = (): void => {
        if (destroyed) return

        const requestId = ++latestRequestId

        // computePosition 为异步：坐标就绪后写 left/top（position 由调用方 CSS 提供）。
        // floating-ui 默认 placement 是 'bottom'，必须显式缺省 'right' 满足"目标右侧"验收契约；
        // 不注入 flip/shift middleware（会把浮窗翻到左侧，违背设计文档"永远在右侧"）。
        void computePosition(ref, content, {
            placement: 'right',
            // 相对视口定位：absolute 会让超出视口的浮窗撑大文档（出现滚动条），
            // fixed 不撑大文档、浮窗钉在视口位置；调用方 options 可覆盖为 'absolute'。
            strategy: 'fixed',
            ...options,
        }).then(({ x, y }) => {
            // 仅最新一次请求可写：旧计算晚到不能覆盖新位置
            if (destroyed || requestId !== latestRequestId) return

            // 取整到整像素：亚像素定位会让文字落到半像素网格上，被抗锯齿抹灰
            content.style.left = `${Math.round(x)}px`
            content.style.top = `${Math.round(y)}px`
        })
    }

    const destroy = (): void => {
        destroyed = true
        latestRequestId++
    }

    update()

    return { update, destroy }
}

/**
 * 将 contentEl 锚定到元素 elementId 上，返回 update / destroy 句柄。
 *
 * @param cy - 已注册 popper 扩展的 Cytoscape 实例
 * @param elementId - 目标节点/边的 ID
 * @param contentEl - 被锚定的 DOM 元素
 * @param options - 透传给 floating-ui 的选项
 * @returns 锚定句柄 { update, destroy }
 */
export function attachElementPopper(
    cy: Core,
    elementId: string,
    contentEl: HTMLElement,
    options?: PopperAnchorOptions,
): PopperAnchorHandle {
    const ele = cy.getElementById(elementId)
    if (ele.length === 0) {
        return { update() {}, destroy() {} }
    }

    // ele.popper 由 registerPopperExtension 注入；返回值为 popperFactory 的返回值。
    const popper = ele.popper({ content: contentEl, popper: options }) as {
        update(): void
        destroy?: () => void
    }

    let rafId: number | null = null

    const cancelScheduledUpdate = (): void => {
        if (rafId === null) return
        cancelAnimationFrame(rafId)
        rafId = null
    }

    const update = (): void => {
        cancelScheduledUpdate()
        popper.update()
    }

    // 高频事件合并到每帧最多重算一次
    const scheduleUpdate = (): void => {
        if (rafId !== null) return
        rafId = requestAnimationFrame(() => {
            rafId = null
            popper.update()
        })
    }

    // 目标位移、画布平移缩放或容器尺寸变化时重算锚定位置
    ele.on('position', scheduleUpdate)
    cy.on('pan zoom resize', scheduleUpdate)

    // 边中点随两端节点移动，但边本身不保证触发 position
    const isEdge = typeof ele.isEdge === 'function' && ele.isEdge()
    const sourceNode = isEdge ? ele.source() : null
    const targetNode = isEdge ? ele.target() : null
    sourceNode?.on('position', scheduleUpdate)
    targetNode?.on('position', scheduleUpdate)

    // 内容元素尺寸变化（如内容更新）后重新锚定
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scheduleUpdate()) : null
    resizeObserver?.observe(contentEl)

    return {
        update,
        destroy: () => {
            cancelScheduledUpdate()
            resizeObserver?.disconnect()
            // CollectionEvents.off 的签名为 (events, selector?, handler?)，需 undefined 占位；
            // CoreEvents.off 有 (events, handler?) 重载，两参直达 handler
            ele.off('position', undefined, scheduleUpdate)
            cy.off('pan zoom resize', scheduleUpdate)
            sourceNode?.off('position', undefined, scheduleUpdate)
            targetNode?.off('position', undefined, scheduleUpdate)
            popper.destroy?.()
        },
    }
}
