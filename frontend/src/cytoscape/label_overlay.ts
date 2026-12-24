// ==================== 本文件完全交给AI维护 ====================
// 如果你是AGENT，请确保这个文件的复杂度与外部核心代码的严格隔离。
// 如果复杂度在某次改动进一步泄露，请及时告知用户。

/**
 * 公式标签浮层：把带公式的节点与边标签按渲染坐标绘制成 DOM。
 *
 * @remarks
 * 只消费 mapper 写入的 data.labelHtml，不读不写 GraphData，也不直接使用原始标签文本。
 * 根元素惰性挂在 document.body 下，pointer-events 为 none；视口、位置与样式事件只置脏标记，
 * 标签 DOM 统一在 Cytoscape render 事件后与画布同帧刷新。
 * 字号固定为模型字号，缩放全程由 transform: scale 跟随视口，不触发重排，避免缩放结束时的垂直跳变。
 * 依赖画布容器与视口等大且同原点（见 frontend/src/AGENTS.md）。
 */

import type { Core, EdgeSingular, NodeSingular } from 'cytoscape'

type CyLabelElement = NodeSingular | EdgeSingular

/** 公式标签浮层句柄。 */
export interface LabelOverlay {
    /** 标记标签列表待同步（仅 data.labelHtml 非空的元素拥有标签）；实际 DOM 更新在下一帧 Cytoscape render 后与画布同帧完成。 */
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

/**
 * 创建公式标签浮层。
 *
 * @remarks
 * 事件只置脏标记；标签 DOM 只在 Cytoscape render 事件回调内更新，与画布同一帧、同一 zoom 快照。
 * 刷新异常在本模块内捕获并上报，不得向 Cytoscape 渲染循环传播；回调内不得调用 Cytoscape 写 API。
 *
 * @param cy - 已创建的 Cytoscape 实例
 * @returns 同步与销毁句柄
 */
export function createLabelOverlay(cy: Core): LabelOverlay {
    let root: HTMLDivElement | null = null
    const entries = new Map<string, LabelEntry>()
    let destroyed = false
    let entriesDirty = false
    let styleDirty = false
    let viewportDirty = false

    cy.on(VIEWPORT_EVENTS, handleViewportChange)
    cy.on(STYLE_EVENTS, handleStyleChange)
    cy.on(RENDER_EVENT, handleRender)

    function handleViewportChange(): void {
        viewportDirty = true
    }

    function handleStyleChange(): void {
        styleDirty = true
    }

    /** render 事件回调：与画布同一帧刷新标签 DOM；异常不得向 Cytoscape 渲染循环传播。 */
    function handleRender(): void {
        if (destroyed) return
        if (!entriesDirty && !styleDirty && !viewportDirty) return

        const flushEntries = entriesDirty
        const flushStyles = styleDirty
        const flushViewport = viewportDirty
        entriesDirty = false
        styleDirty = false
        viewportDirty = false

        try {
            if (flushEntries) {
                syncEntries()
            } else if (flushStyles) {
                refreshAllEntries()
            } else if (flushViewport) {
                refreshViewportEntries()
            }
        } catch (error) {
            reportFlushFailure(error)
        }
    }

    function sync(): void {
        if (destroyed) return
        entriesDirty = true
    }

    /** render 时扫描当前图元素：创建 / 更新 / 移除标签条目并全量刷新。 */
    function syncEntries(): void {
        const liveIds = new Set<string>()

        cy.elements().forEach((ele) => {
            let id: string | null = null
            try {
                const html = readLabelHtml(ele)
                if (html === null) return

                id = ele.id()
                liveIds.add(id)
                const entry = getOrCreateEntry(id)
                applyHtml(entry, html)
                refreshFullEntry(entry, ele)
            } catch (error) {
                if (id !== null) liveIds.add(id)
                reportFlushFailure(error)
            }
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

    /** render 时刷新已有公式标签的位置与变换，跳过隐藏条目。 */
    function refreshViewportEntries(): void {
        for (const [id, entry] of entries) {
            if (entry.hidden) continue
            try {
                const ele = cy.getElementById(id)
                if (!ele || ele.length === 0) continue
                refreshViewportEntry(entry, ele as CyLabelElement)
            } catch (error) {
                reportFlushFailure(error)
            }
        }
    }

    /** render 时刷新透明度、颜色等非缩放样式与位置。 */
    function refreshAllEntries(): void {
        for (const [id, entry] of entries) {
            try {
                const ele = cy.getElementById(id)
                if (!ele || ele.length === 0) continue
                refreshFullEntry(entry, ele as CyLabelElement)
            } catch (error) {
                reportFlushFailure(error)
            }
        }
    }

    function refreshViewportEntry(entry: LabelEntry, ele: CyLabelElement): void {
        const position = readElementPosition(ele)
        if (position === null) {
            hideEntry(entry)
            return
        }
        applyTransform(entry, position, cy.zoom())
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
        applyTransform(entry, position, cy.zoom())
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
        entriesDirty = false
        styleDirty = false
        viewportDirty = false
        cy.off(VIEWPORT_EVENTS, handleViewportChange)
        cy.off(STYLE_EVENTS, handleStyleChange)
        cy.off(RENDER_EVENT, handleRender)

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
    // 性能：用 2D translate 定位、缩放统一由 scale 表达：字号不变避免重排，也不提升合成层导致亚像素重采样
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
    entry.element.style.fontSize = `${styles.baseFontSize}px`
    entry.element.style.lineHeight = styles.lineHeight
    entry.element.style.fontFamily = styles.fontFamily
    entry.element.style.fontWeight = styles.fontWeight
    entry.element.style.color = styles.color
    entry.element.style.opacity = styles.opacity
    entry.element.style.setProperty('-webkit-text-stroke-width', styles.textStrokeWidth)
    entry.element.style.setProperty('-webkit-text-stroke-color', styles.textStrokeColor)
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
const RENDER_EVENT = 'render'
const OVERLAY_Z_INDEX = '10'
const DEFAULT_FONT_SIZE_PX = 16
const DEFAULT_LINE_HEIGHT = '1.5'
const NODE_FORMULA_OUTLINE_WIDTH = 1

/** 隔离 render 刷新异常：只上报开发者通道，不能向 Cytoscape 渲染循环传播。 */
function reportFlushFailure(error: unknown): void {
    console.error('[label_overlay] 标签 DOM 刷新异常（已隔离，不影响 Cytoscape 渲染循环）：', error)
}
