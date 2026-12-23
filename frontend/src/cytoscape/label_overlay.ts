/**
 * 公式标签浮层：把带公式的节点与边标签按渲染坐标绘制成 DOM。
 *
 * @remarks
 * 只消费 mapper 写入的 data.labelHtml，不读不写 GraphData，也不直接使用原始标签文本。
 * 根元素惰性挂在 document.body 下，pointer-events 为 none；平移、缩放、尺寸与样式变化时随 Cytoscape 事件刷新。
 * 缩放期间用 transform: scale 跟随视口，停止后再提交字号，避免每帧重排公式标签。
 * 依赖画布容器与视口等大且同原点（见 frontend/src/AGENTS.md）。
 */

import type { Core, EdgeSingular, NodeSingular } from 'cytoscape'

type CyLabelElement = NodeSingular | EdgeSingular

/** 公式标签浮层句柄。 */
export interface LabelOverlay {
    /** 按当前 Cytoscape 元素同步标签 DOM：仅 data.labelHtml 非空的元素拥有标签。 */
    sync(): void
    /** 解绑事件并移除根 DOM 与全部子标签；重复调用安全。 */
    destroy(): void
}

interface LabelEntry {
    element: HTMLDivElement
    html: string | null
    styleSignature: string | null
    transform: string | null
    hidden: boolean
    baseFontSize: number
    fontSizePx: number | null
    committedZoom: number
}

interface LabelBaseStyles {
    baseFontSize: number
    lineHeight: string
    fontFamily: string
    fontWeight: string
    color: string
    opacity: string
    textStrokeWidth: string
    textStrokeColor: string
}

type RefreshMode = 'viewport' | 'full'

/**
 * 创建公式标签浮层。
 *
 * @param cy - 已创建的 Cytoscape 实例
 * @returns 同步与销毁句柄
 */
export function createLabelOverlay(cy: Core): LabelOverlay {
    let root: HTMLDivElement | null = null
    const entries = new Map<string, LabelEntry>()
    let destroyed = false
    let refreshScheduled = false
    let pendingRefresh: RefreshMode | null = null
    let zoomCommitTimer: ReturnType<typeof setTimeout> | null = null
    let lastObservedZoom = cy.zoom()

    cy.on(VIEWPORT_EVENTS, handleViewportChange)
    cy.on(STYLE_EVENTS, handleStyleChange)

    function handleViewportChange(): void {
        scheduleRefresh('viewport')
        const zoom = cy.zoom()
        if (zoom === lastObservedZoom) return

        lastObservedZoom = zoom
        scheduleZoomCommit()
    }

    function handleStyleChange(): void {
        scheduleRefresh('full')
    }

    function scheduleRefresh(mode: RefreshMode): void {
        if (destroyed) return
        if (mode === 'full' || pendingRefresh === null) {
            pendingRefresh = mode
        }
        if (refreshScheduled) return

        refreshScheduled = true
        queueMicrotask(() => {
            if (!refreshScheduled) return
            refreshScheduled = false
            if (destroyed) return

            const current = pendingRefresh
            pendingRefresh = null
            if (current === 'full') {
                refreshAllEntries()
            } else if (current === 'viewport') {
                refreshViewportEntries()
            }
        })
    }

    function scheduleZoomCommit(): void {
        if (zoomCommitTimer !== null) clearTimeout(zoomCommitTimer)
        zoomCommitTimer = setTimeout(commitZoom, ZOOM_COMMIT_DELAY_MS)
    }

    function clearZoomCommitTimer(): void {
        if (zoomCommitTimer === null) return
        clearTimeout(zoomCommitTimer)
        zoomCommitTimer = null
    }

    function sync(): void {
        if (destroyed) return
        refreshScheduled = false
        pendingRefresh = null
        clearZoomCommitTimer()

        const zoom = cy.zoom()
        lastObservedZoom = zoom
        const liveIds = new Set<string>()

        cy.elements().forEach((ele) => {
            const html = readLabelHtml(ele)
            if (html === null) return

            const id = ele.id()
            liveIds.add(id)
            const entry = getOrCreateEntry(id)
            entry.committedZoom = zoom
            applyHtml(entry, html)
            refreshFullEntry(entry, ele)
        })

        for (const [id, entry] of entries) {
            if (liveIds.has(id)) continue
            entry.element.remove()
            entries.delete(id)
        }

        if (entries.size === 0 && root) {
            root.remove()
            root = null
        }
    }

    /** 视口、位置与样式事件合并到一次微任务，只刷新已有公式标签。 */
    function refreshViewportEntries(): void {
        for (const [id, entry] of entries) {
            if (entry.hidden) continue
            const ele = cy.getElementById(id)
            if (!ele || ele.length === 0) continue
            refreshViewportEntry(entry, ele as CyLabelElement)
        }
    }

    /** 样式变化时刷新透明度、颜色等非缩放样式，并保持当前变换比例。 */
    function refreshAllEntries(): void {
        for (const [id, entry] of entries) {
            const ele = cy.getElementById(id)
            if (!ele || ele.length === 0) continue
            refreshFullEntry(entry, ele as CyLabelElement)
        }
    }

    function refreshViewportEntry(entry: LabelEntry, ele: CyLabelElement): void {
        const position = readElementPosition(ele)
        if (position === null) {
            hideEntry(entry)
            return
        }
        applyTransform(entry, position, cy.zoom() / entry.committedZoom)
    }

    function refreshFullEntry(entry: LabelEntry, ele: CyLabelElement): void {
        if (!ele.visible()) {
            hideEntry(entry)
            return
        }
        const position = readElementPosition(ele)
        if (position === null) {
            hideEntry(entry)
            return
        }
        showEntry(entry)
        applyBaseStyles(entry, computeBaseStyles(ele))
        applyFontSize(entry)
        applyTransform(entry, position, cy.zoom() / entry.committedZoom)
    }

    function commitZoom(): void {
        zoomCommitTimer = null
        if (destroyed) return

        const zoom = cy.zoom()
        lastObservedZoom = zoom
        for (const [id, entry] of entries) {
            if (entry.committedZoom === zoom) continue
            const ele = cy.getElementById(id)
            if (!ele || ele.length === 0) continue

            entry.committedZoom = zoom
            applyFontSize(entry)
            if (entry.hidden) continue
            const position = readElementPosition(ele as CyLabelElement)
            if (position === null) continue
            applyTransform(entry, position, 1)
        }
    }

    function getOrCreateEntry(id: string): LabelEntry {
        const existing = entries.get(id)
        if (existing) return existing

        const overlayRoot = ensureRoot()
        const element = createLabelElement()
        overlayRoot.appendChild(element)

        const entry: LabelEntry = {
            element,
            html: null,
            styleSignature: null,
            transform: null,
            hidden: false,
            baseFontSize: DEFAULT_FONT_SIZE_PX,
            fontSizePx: null,
            committedZoom: cy.zoom(),
        }
        entries.set(id, entry)
        return entry
    }

    function ensureRoot(): HTMLDivElement {
        if (root) return root

        const overlayRoot = document.createElement('div')
        overlayRoot.style.position = 'fixed'
        overlayRoot.style.left = '0'
        overlayRoot.style.top = '0'
        overlayRoot.style.pointerEvents = 'none'
        overlayRoot.style.zIndex = OVERLAY_Z_INDEX
        document.body.appendChild(overlayRoot)

        root = overlayRoot
        return overlayRoot
    }

    function destroy(): void {
        if (destroyed) return
        destroyed = true
        refreshScheduled = false
        pendingRefresh = null
        clearZoomCommitTimer()
        cy.off(VIEWPORT_EVENTS, handleViewportChange)
        cy.off(STYLE_EVENTS, handleStyleChange)

        for (const entry of entries.values()) {
            entry.element.remove()
        }
        entries.clear()
        root?.remove()
        root = null
    }

    return { sync, destroy }
}

function readLabelHtml(ele: CyLabelElement): string | null {
    const value: unknown = ele.data('labelHtml')
    return typeof value === 'string' && value.length > 0 ? value : null
}

function readElementPosition(ele: CyLabelElement): { x: number; y: number } | null {
    const position: { x: number; y: number } | undefined = ele.isNode()
        ? ele.renderedPosition()
        : (ele as EdgeSingular).renderedMidpoint()
    if (position === undefined || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
        return null
    }
    return position
}

function applyHtml(entry: LabelEntry, html: string): void {
    if (entry.html === html) return
    entry.html = html
    entry.element.innerHTML = html
}

function hideEntry(entry: LabelEntry): void {
    if (entry.hidden) return
    entry.hidden = true
    // 隐藏期间位置可能继续变化，复出时重新写入 transform
    entry.transform = null
    entry.element.style.display = 'none'
}

function showEntry(entry: LabelEntry): void {
    if (!entry.hidden) return
    entry.hidden = false
    entry.element.style.display = 'block'
}

function applyTransform(entry: LabelEntry, position: { x: number; y: number }, scale: number): void {
    // 性能：用 2D translate 定位且静止态不附加 scale，避免标签被提升为合成层后在亚像素位置重采样发虚
    const base = `translate(${position.x}px, ${position.y}px) translate(-50%, -50%)`
    const transform = scale === 1 ? base : `${base} scale(${formatScale(scale)})`
    if (entry.transform === transform) return
    entry.transform = transform
    entry.element.style.transform = transform
}

function formatScale(scale: number): string {
    return String(Number(scale.toFixed(6)))
}

function computeBaseStyles(ele: CyLabelElement): LabelBaseStyles {
    const textOpacity = readNumberStyle(ele, 'text-opacity', 1)
    const nativeOutlineWidth = readNumberStyle(ele, 'text-outline-width', 0)
    // 节点公式排版密集，外扩描边上限收窄到 1px；纯文本节点标签仍用 cy_style 的 2px
    const outlineWidth = ele.isNode() ? Math.min(nativeOutlineWidth, NODE_FORMULA_OUTLINE_WIDTH) : nativeOutlineWidth
    const outlineColor = readStyleValue(ele, 'text-outline-color')
    const hasOutline = outlineWidth > 0 && outlineColor !== null

    return {
        baseFontSize: readNumberStyle(ele, 'font-size', DEFAULT_FONT_SIZE_PX),
        lineHeight: readStyleValue(ele, 'line-height') ?? DEFAULT_LINE_HEIGHT,
        fontFamily: readStyleValue(ele, 'font-family') ?? '',
        fontWeight: readStyleValue(ele, 'font-weight') ?? '',
        color: readStyleValue(ele, 'color') ?? '',
        opacity: String(textOpacity * ele.effectiveOpacity()),
        // 画布描边线宽是 2 * outlineWidth（stroke 居中绘制）；CSS text-stroke 同样居中，需乘 2 并对齐为外扩宽度
        textStrokeWidth: hasOutline ? `${outlineWidth * 2}px` : '0px',
        textStrokeColor: hasOutline ? outlineColor : 'transparent',
    }
}

function applyBaseStyles(entry: LabelEntry, styles: LabelBaseStyles): void {
    const signature = [
        String(styles.baseFontSize),
        styles.lineHeight,
        styles.fontFamily,
        styles.fontWeight,
        styles.color,
        styles.opacity,
        styles.textStrokeWidth,
        styles.textStrokeColor,
    ].join('\n')
    if (entry.styleSignature === signature) return

    entry.styleSignature = signature
    entry.baseFontSize = styles.baseFontSize
    entry.element.style.lineHeight = styles.lineHeight
    entry.element.style.fontFamily = styles.fontFamily
    entry.element.style.fontWeight = styles.fontWeight
    entry.element.style.color = styles.color
    entry.element.style.opacity = styles.opacity
    entry.element.style.setProperty('-webkit-text-stroke-width', styles.textStrokeWidth)
    entry.element.style.setProperty('-webkit-text-stroke-color', styles.textStrokeColor)
}

function applyFontSize(entry: LabelEntry): void {
    const fontSizePx = entry.baseFontSize * entry.committedZoom
    if (entry.fontSizePx === fontSizePx) return
    entry.fontSizePx = fontSizePx
    entry.element.style.fontSize = `${fontSizePx}px`
}

function readStyleValue(ele: CyLabelElement, name: string): string | null {
    const value = ele.style(name)
    if (value === null || value === undefined || value === '') return null
    return String(value)
}

function readNumberStyle(ele: CyLabelElement, name: string, fallback: number): number {
    const value = readStyleValue(ele, name)
    if (value === null) return fallback
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : fallback
}

function createLabelElement(): HTMLDivElement {
    const element = document.createElement('div')
    element.style.position = 'absolute'
    element.style.left = '0'
    element.style.top = '0'
    element.style.pointerEvents = 'none'
    element.style.whiteSpace = 'pre-wrap'
    element.style.width = 'max-content'
    element.style.textAlign = 'center'
    element.style.display = 'block'
    // 性能：不设 will-change，避免每个公式标签被提升为独立合成层
    element.style.contain = 'layout style'
    element.style.setProperty('paint-order', 'stroke fill')
    return element
}

const VIEWPORT_EVENTS = 'pan zoom resize position'
const STYLE_EVENTS = 'style'
const OVERLAY_Z_INDEX = '10'
const DEFAULT_FONT_SIZE_PX = 16
const DEFAULT_LINE_HEIGHT = '1.5'
const ZOOM_COMMIT_DELAY_MS = 60
const NODE_FORMULA_OUTLINE_WIDTH = 1
