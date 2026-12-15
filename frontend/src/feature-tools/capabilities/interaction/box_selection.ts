/**
 * 框选能力：一次会话的阈值、模型矩形、选框遮罩与命中收集。
 *
 * @remarks
 * 遮罩自建自管并挂 `document.body`；命中判定统一在模型空间，屏幕坐标只用于起框阈值与遮罩定位。
 */

import type { NodeId } from '@my-project/graph-engine'

import type { Point } from '@/input/types'

/** 起框阈值（屏幕 px）：位移未达此值时 `progress` 隐藏遮罩并返回 `null`。 */
const BOX_SELECTION_DRAG_THRESHOLD_PX = 4

/**
 * 归一化矩形（左上 / 右下）。
 *
 * @remarks
 * 命中收集用的矩形在模型坐标系下；起点与终点各经 `toModel` 换算后取 min / max 得到，不夹视口。
 */
export interface ModelRect {
    left: number
    top: number
    right: number
    bottom: number
}

/**
 * 一次框选会话的生命周期与实时命中结果。
 *
 * @remarks
 * 工厂而非单例；遮罩由能力创建与清理。
 */
export interface BoxSelection {
    /** 起框，记录屏幕起点并隐藏遮罩 */
    begin(position: Point): void
    /** 跟手推进：未达阈值隐藏遮罩并返回 `null`；越过阈值更新遮罩并返回当前框内节点 */
    progress(position: Point): NodeId[] | null
    /** 结算：越过阈值以模型矩形调 `nodesInRect` 并原样返回，否则返回 `null`；随后清会话与遮罩 */
    end(position: Point): NodeId[] | null
    /** 丢弃会话并移除遮罩 */
    abort(): void
}

/** 框选能力对渲染层的全部要求：坐标换算、命中收集与屏幕换算。 */
interface BoxSelectionPrimitives {
    /** 容器局部坐标 → 模型坐标，指向 `useRenderer` 的 `toModelPosition` */
    toModel(position: Point): Point
    /** 与模型矩形相交的节点 ID；由渲染层实现，只收集 visible 节点的本体包围盒（闭区间相交） */
    nodesInRect(rect: ModelRect): NodeId[]
    /** 模型坐标 → 容器局部坐标，用于把模型矩形换算为遮罩的屏幕位置 */
    toScreen(model: Point): Point
}

/**
 * 创建框选能力。
 *
 * @remarks
 * 遮罩首次越过阈值时创建并挂 `document.body`，`end` / `abort` 时移除。
 *
 * @param primitives - 坐标换算 `toModel` / `toScreen` 与命中收集 `nodesInRect`
 * @returns 框选会话
 */
export function createBoxSelection(primitives: BoxSelectionPrimitives): BoxSelection {
    /** 会话起框点（屏幕坐标）；null 表示无会话。 */
    let startScreen: Point | null = null
    /** 最新指针位置（屏幕坐标），用于阈值判断与遮罩定位。 */
    let currentScreen: Point | null = null
    /** 遮罩元素；越过阈值时惰性创建并挂到 body，end / abort 移除。 */
    let overlay: HTMLDivElement | null = null

    function begin(position: Point): void {
        startScreen = position
        currentScreen = position
        hideOverlay()
    }

    function progress(position: Point): NodeId[] | null {
        if (startScreen === null) {
            hideOverlay()
            return null
        }

        currentScreen = position
        if (!isBeyondThreshold(startScreen, currentScreen)) {
            hideOverlay()
            return null
        }

        const rect = currentModelRect(startScreen, currentScreen)
        showOverlay(rect)
        return primitives.nodesInRect(rect)
    }

    function end(position: Point): NodeId[] | null {
        if (startScreen === null) {
            removeOverlay()
            return null
        }

        currentScreen = position
        const rect = isBeyondThreshold(startScreen, currentScreen) ? currentModelRect(startScreen, currentScreen) : null
        removeOverlay()
        clearSession()
        return rect === null ? null : primitives.nodesInRect(rect)
    }

    function abort(): void {
        removeOverlay()
        clearSession()
    }

    function currentModelRect(start: Point, current: Point): ModelRect {
        return normalizeRect(primitives.toModel(start), primitives.toModel(current))
    }

    function showOverlay(rect: ModelRect): void {
        overlay ??= createOverlay()
        const screenRect = normalizeRect(
            primitives.toScreen({ x: rect.left, y: rect.top }),
            primitives.toScreen({ x: rect.right, y: rect.bottom }),
        )
        overlay.style.left = `${screenRect.left}px`
        overlay.style.top = `${screenRect.top}px`
        overlay.style.width = `${screenRect.right - screenRect.left}px`
        overlay.style.height = `${screenRect.bottom - screenRect.top}px`
        overlay.style.display = 'block'
    }

    function hideOverlay(): void {
        if (overlay !== null) {
            overlay.style.display = 'none'
        }
    }

    function removeOverlay(): void {
        overlay?.remove()
        overlay = null
    }

    function clearSession(): void {
        startScreen = null
        currentScreen = null
    }

    return { begin, progress, end, abort }
}

/** 把两个点位归一化为左上 / 右下的矩形，两点先后方向任意；模型与屏幕坐标通用。 */
function normalizeRect(start: Point, end: Point): ModelRect {
    return {
        left: Math.min(start.x, end.x),
        top: Math.min(start.y, end.y),
        right: Math.max(start.x, end.x),
        bottom: Math.max(start.y, end.y),
    }
}

/** 屏幕位移是否达到起框阈值；矩形结算在模型空间，阈值判定在屏幕空间。 */
function isBeyondThreshold(start: Point, end: Point): boolean {
    return Math.hypot(end.x - start.x, end.y - start.y) >= BOX_SELECTION_DRAG_THRESHOLD_PX
}

/** 创建选框遮罩：挂 `document.body`，`fixed` 定位、不拦截指针；初始隐藏。 */
function createOverlay(): HTMLDivElement {
    const created = document.createElement('div')
    created.className = 'box-selection-overlay'
    created.style.position = 'fixed'
    created.style.pointerEvents = 'none'
    created.style.border = '1px dashed #3b82f6'
    created.style.backgroundColor = 'rgba(59, 130, 246, 0.12)'
    created.style.zIndex = '60'
    created.style.display = 'none'
    document.body.appendChild(created)
    return created
}
