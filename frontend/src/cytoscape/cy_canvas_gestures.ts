/**
 * 画布指针手势的唯一状态机：中键平移与左键框选是同一个「进行中的手势」状态的两个模式。
 *
 * @remarks
 * 只把 DOM 指针事件翻译为「视口平移」或「节点 ID 集合 + 修饰键」，不判断任何工具语义——
 * 哪些节点算选中、`altKey` 是叠加还是翻转，都由回调方决定。
 *
 * 不变量：
 * 1. 同一时刻至多一个手势；按下只能进入 pan（中键）或 box（左键、框选启用且指针下方无元素），其余按键不介入。
 * 2. 左键在框选未启用时不平移、不画框——相机只保留中键这一条通道。
 * 3. 框选按终态位移判定：未达阈值即松开不产生回调，本次手势由 Cytoscape 视为点击，本层不吞任何 Cy 事件。
 * 4. 命中集合 = 与矩形相交且 `visible()` 的节点；边的包围盒不参与框选。
 * 5. 平移按容器 css px 与视口平移量 1:1 换算，不乘缩放比。
 * 6. 不改写光标——容器光标由 Cytoscape 自己维护。
 */

import type { Core } from 'cytoscape'
import type { NodeId } from '@my-project/graph-engine'

import type { BoxRect } from './cy_box_geometry'
import { boundingBoxIntersectsRect, clampToRange, normalizeBoxRect } from './cy_box_geometry'

/** 点击与拖拽的分界；该值须与 Cytoscape 合成 `tap` 的位移阈值一致，否则同一次松开会被两边都认领。 */
const BOX_SELECTION_DRAG_THRESHOLD_PX = 4

/** 手势向装配层索取的状态与投递语义事件的通道。 */
export interface CanvasGestureCapabilities {
    /** 左键拖拽是否属于框选。由调用方按工具状态回答，本层不读取工具 id。 */
    isBoxSelectionEnabled(): boolean
    /** 框选结束；`modifiers.altKey` 原样透传，由回调方解释为叠加或翻转。 */
    onBoxSelectionEnded(nodeIds: NodeId[], modifiers: { altKey: boolean }): void
}

/** 手势状态机的持有句柄。 */
export interface CanvasGestureHandle {
    /** 丢弃进行中的手势并移除遮罩；已发生的视口平移不回滚。 */
    abort(): void
    /** 解除容器监听并丢弃手势；调用后无残留，不可复用。 */
    destroy(): void
}

interface PanGesture {
    mode: 'pan'
    pointerId: number
    /** 上一次 pointermove 的 client 坐标，用于逐帧增量。 */
    lastClientX: number
    lastClientY: number
}

interface BoxGesture {
    mode: 'box'
    pointerId: number
    startClientX: number
    startClientY: number
}

type CanvasGesture = PanGesture | BoxGesture

/**
 * 在 Cytoscape 容器上挂载画布手势状态机。
 *
 * @param cy - 目标 Cytoscape 实例，平移经其 `panBy` 生效、命中经其节点集合收集
 * @param container - 承载画布的 DOM 容器；指针监听、指针捕获与遮罩都落在此元素上
 * @param capabilities - 框选启用谓词与框选结束回调；按调用时刻求值，可晚于本函数登记
 * @returns 手势句柄；调用方须持有，并在销毁时调 `destroy`
 */
export function attachCanvasGestures(
    cy: Core,
    container: HTMLElement,
    capabilities: CanvasGestureCapabilities,
): CanvasGestureHandle {
    let gesture: CanvasGesture | null = null
    let overlay: HTMLDivElement | null = null

    container.addEventListener('pointerdown', beginGesture)
    container.addEventListener('pointermove', updateGesture)
    container.addEventListener('pointerup', endGesture)
    container.addEventListener('pointercancel', abort)

    function beginGesture(event: PointerEvent): void {
        if (gesture !== null) {
            return
        }

        if (event.button === 1) {
            // 中键按下即拦：否则浏览器会把它解释为自动滚动 / 滚动锚点
            event.preventDefault()

            gesture = {
                mode: 'pan',
                pointerId: event.pointerId,
                lastClientX: event.clientX,
                lastClientY: event.clientY,
            }
            container.setPointerCapture(event.pointerId)
            return
        }

        if (event.button === 0 && capabilities.isBoxSelectionEnabled()) {
            // 按在节点 / 边上时归 Cytoscape 的 tap 与元素拖拽，本次手势不建状态、不设捕获
            if (isPointerOverElement(cy, container, event.clientX, event.clientY)) {
                return
            }

            gesture = {
                mode: 'box',
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
            }
            container.setPointerCapture(event.pointerId)
        }
    }

    function updateGesture(event: PointerEvent): void {
        const currentGesture = gesture
        if (currentGesture === null || event.pointerId !== currentGesture.pointerId) {
            return
        }

        if (currentGesture.mode === 'pan') {
            cy.panBy({
                x: event.clientX - currentGesture.lastClientX,
                y: event.clientY - currentGesture.lastClientY,
            })
            currentGesture.lastClientX = event.clientX
            currentGesture.lastClientY = event.clientY
            return
        }

        // 谓词在拖拽途中转假：左键已交还 Cytoscape，本次框选不得继续
        if (!capabilities.isBoxSelectionEnabled()) {
            abort()
            return
        }

        if (overlay === null) {
            if (!isBeyondDragThreshold(currentGesture, event.clientX, event.clientY)) {
                return
            }

            overlay = createOverlay()
        }

        positionOverlay(containerRect(currentGesture, event.clientX, event.clientY))
    }

    function endGesture(event: PointerEvent): void {
        const currentGesture = gesture
        if (currentGesture === null || event.pointerId !== currentGesture.pointerId) {
            return
        }

        gesture = null
        releaseCapturedPointer(container, currentGesture.pointerId)

        if (currentGesture.mode === 'pan') {
            return
        }

        const selectionRect = isBeyondDragThreshold(currentGesture, event.clientX, event.clientY)
            ? containerRect(currentGesture, event.clientX, event.clientY)
            : null
        removeOverlay()

        // 未达阈值 = 点击，Cy 自行派发 `tap`；达阈值但谓词已转假 = 本次手势不再属于框选
        if (selectionRect === null || !capabilities.isBoxSelectionEnabled()) {
            return
        }

        capabilities.onBoxSelectionEnded(collectNodeIds(selectionRect), { altKey: event.altKey })
    }

    function abort(): void {
        const currentGesture = gesture
        gesture = null
        removeOverlay()

        if (currentGesture !== null) {
            releaseCapturedPointer(container, currentGesture.pointerId)
        }
    }

    function destroy(): void {
        container.removeEventListener('pointerdown', beginGesture)
        container.removeEventListener('pointermove', updateGesture)
        container.removeEventListener('pointerup', endGesture)
        container.removeEventListener('pointercancel', abort)
        abort()
    }

    function isBeyondDragThreshold(currentGesture: BoxGesture, clientX: number, clientY: number): boolean {
        const movedDistance = Math.hypot(clientX - currentGesture.startClientX, clientY - currentGesture.startClientY)

        return movedDistance >= BOX_SELECTION_DRAG_THRESHOLD_PX
    }

    function containerRect(currentGesture: BoxGesture, clientX: number, clientY: number): BoxRect {
        const bounds = container.getBoundingClientRect()

        return normalizeBoxRect(
            {
                x: clampToRange(currentGesture.startClientX - bounds.left, bounds.width),
                y: clampToRange(currentGesture.startClientY - bounds.top, bounds.height),
            },
            {
                x: clampToRange(clientX - bounds.left, bounds.width),
                y: clampToRange(clientY - bounds.top, bounds.height),
            },
        )
    }

    function collectNodeIds(rect: BoxRect): NodeId[] {
        const nodeIds: NodeId[] = []

        cy.nodes().forEach((node) => {
            if (!node.visible()) {
                return
            }

            /** 只看节点本体：标签与 overlay 的外扩不参与命中。 */
            const box = node.renderedBoundingBox({ includeLabels: false, includeOverlays: false })
            if (boundingBoxIntersectsRect(box, rect)) {
                nodeIds.push(node.id() as NodeId)
            }
        })

        return nodeIds
    }

    function createOverlay(): HTMLDivElement {
        if (getComputedStyle(container).position === 'static') {
            container.style.position = 'relative'
        }

        const overlayElement = document.createElement('div')
        overlayElement.style.position = 'absolute'
        overlayElement.style.pointerEvents = 'none'
        overlayElement.style.border = '1px dashed #3b82f6'
        overlayElement.style.backgroundColor = 'rgba(59, 130, 246, 0.12)'
        overlayElement.style.zIndex = '1'
        container.appendChild(overlayElement)

        return overlayElement
    }

    function positionOverlay(rect: BoxRect): void {
        if (overlay === null) {
            return
        }

        overlay.style.left = `${rect.left}px`
        overlay.style.top = `${rect.top}px`
        overlay.style.width = `${rect.right - rect.left}px`
        overlay.style.height = `${rect.bottom - rect.top}px`
    }

    function removeOverlay(): void {
        overlay?.remove()
        overlay = null
    }

    return { abort, destroy }
}

/**
 * 释放容器持有的指针捕获。
 *
 * @remarks
 * 只释放、不建立。未持有该指针时静默返回：手势可能已被别的路径结束。
 */
function releaseCapturedPointer(container: HTMLElement, pointerId: number): void {
    if (!container.hasPointerCapture(pointerId)) {
        return
    }

    container.releasePointerCapture(pointerId)
}

/** Cytoscape 渲染器的命中查询：`cy.renderer()` 不在库的公开类型里，只声明本层用到的方法。 */
interface CyRendererHitTest {
    findNearestElement(
        renderedX: number,
        renderedY: number,
        interactiveElementsOnly: boolean,
        isTouch: boolean,
    ): unknown
}

/**
 * 指针下方是否有图元素，坐标取容器局部坐标系。
 *
 * @remarks
 * 判定交给 Cytoscape 自己的命中算法，节点圆形与边曲线才与 `tap` 一致；
 * `interactiveElementsOnly` 取 true，与 tap 路径同口径（`events: 'no'` 的预览元素不阻挡框选）。
 * 渲染器内部 API 缺失时按「无元素」处理：退化为不判空间的旧行为，不抛错。
 */
function isPointerOverElement(cy: Core, container: HTMLElement, clientX: number, clientY: number): boolean {
    const renderer = (cy as Core & { renderer?(): CyRendererHitTest | undefined }).renderer?.()
    if (typeof renderer?.findNearestElement !== 'function') {
        return false
    }

    const bounds = container.getBoundingClientRect()

    return renderer.findNearestElement(clientX - bounds.left, clientY - bounds.top, true, false) !== undefined
}
