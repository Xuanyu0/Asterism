/**
 * Cytoscape 渲染运行时单例 composable。
 *
 * @remarks
 * 调用契约：
 * 首次调用必须传 containerRef 创建单例；后续调用不传参，返回同一实例。
 */

import cytoscape from 'cytoscape'
import cytoscapeCanvas from 'cytoscape-canvas'
import type { Core } from 'cytoscape'
import type { Ref } from 'vue'

import type { GraphData, NodePosition } from '@my-project/graph-engine'
import { DEFAULT_LAYOUT_PARAMETERS } from '@my-project/graph-engine'

import type { Hit, Point } from '@/input/types'

import * as cyCoords from './utils/cy_coords'
import { mapGraphDataToCyElements } from './utils/mapper-utils/cy_element_mapper'
import { createCytoscapeStyle } from './cy_style'
import { attachElementPopper, registerPopperExtension } from './cy_popper'

import type { PopperAnchorHandle, PopperAnchorOptions } from './cy_popper'

// 注册 cytoscape-canvas 扩展（用于格点背景）
cytoscape.use(cytoscapeCanvas)

// 注册 cytoscape-popper 扩展（浮空窗锚定；v4 必须在任意 ele.popper() 调用前注册）
registerPopperExtension()

// 模块级 renderer 单例引用
let singleton: RendererAPI | null = null

/** 同一元素上的一段临时样式动画。 */
interface ActiveStyleAnimation {
    names: readonly string[]
    token: symbol
    onComplete?: () => void
}

/** 某 owner 最近一次的完整样式声明，以及它在声明序列中的次序。 */
interface StyleDeclaration {
    order: number
    targets: Map<string, Readonly<Record<string, number | string>>>
}

/** 声明内补间的动效参数。 */
export interface StyleDeclarationMotion {
    /** 时长（毫秒）。 */
    durationMs: number
    /** 缓动。 */
    easing: cytoscape.Css.TransitionTimingFunction
}

/** 临时样式过渡的选项；缺省采用 Cytoscape 的默认动画参数。 */
export interface ElementStyleAnimationOptions {
    /** 时长（毫秒）；缺省 400ms。 */
    durationMs?: number
    /** 缓动；缺省 linear。 */
    easing?: cytoscape.Css.TransitionTimingFunction
    /**
     * 正常结束后、清理临时样式前调用。
     *
     * @remarks
     * 用于先摘掉持久 class / 更新持久状态，再露出新的基准样式；
     * 动画被替换或取消时不调用。
     */
    onComplete?: () => void
}

/**
 * useRenderer 返回的 API 接口。
 *
 * @remarks
 * 外部无法通过此 API 获取裸 Cytoscape 实例。
 */
interface RendererAPI {
    /**
     * 创建 Cytoscape 实例并挂载到 DOM 容器，绑定格点层。
     * 初始 elements 为空，真实图元素由 {@link syncFromGraphData} 注入。
     *
     * @remarks
     * 只能在 `containerRef.value` 存在后调用；容器缺失时静默返回。
     * 相机不接受 Cytoscape 的原生平移与缩放：二者在初始化即关闭；平移中键由调用方的相机能力驱动，缩放经 {@link zoomTo}。
     */
    mount(): void

    /**
     * 销毁当前 Cytoscape 实例并释放全部资源：格点层、定时器、元素 class 表、样式声明表与声明补间句柄。
     *
     * @remarks
     * 组件卸载前必须调用。
     */
    destroy(): void

    /**
     * 将 GraphData 重新映射为 CyElements 并整体注入。
     *
     * @remarks
     * 未挂载时静默返回。
     *
     * @param graphData - 当前 GraphData（来自 `graphStore.graphView`）
     */
    syncFromGraphData(graphData: GraphData): void

    /**
     * 将视口动画移动到指定元素，并施加短暂高亮提示。
     *
     * @remarks
     * 高亮 1.2s 后自动移除。
     * 当前缩放级别低于 1 时提升到 1，保证目标元素清晰可辨。
     *
     * @param elementId - 目标节点/边的 ID，与 CyElements 中的 id 一致
     */
    centerOnElement(elementId: string): void

    /**
     * 将视口复位到原点（pan 为 (0,0)，zoom 为 1）。
     *
     * @remarks
     * 提供动画过渡以平滑回到默认视角，供用户丢失节点时找回默认视野。
     */
    resetView(): void

    /**
     * 获取节点的当前视觉位置。
     *
     * @remarks
     * 只读取 Cy 视觉层的当前坐标，而非 GraphData 中持久化的坐标。
     *
     * @param nodeId - 目标节点 ID
     */
    getNodePosition(nodeId: string): NodePosition | null

    /**
     * 把节点瞬时放到起点，再以固定时长先快后慢地移动到终点。
     *
     * @remarks
     * 节点不在当前渲染中时静默返回；同一节点上的既有动画会先停止。
     * 只动位置，不改 GraphData；供预览层让边端点生长。
     *
     * @param nodeId - 目标节点 ID
     * @param from - 动画起点（模型坐标）
     * @param to - 动画终点（模型坐标）
     * @param durationMs - 动画时长（毫秒）
     */
    animateNodePosition(nodeId: string, from: NodePosition, to: NodePosition, durationMs: number): void

    /**
     * 停止节点上正在运行的动画。
     *
     * @param nodeId - 目标节点 ID
     */
    stopNodeAnimation(nodeId: string): void

    /**
     * 把一批元素的样式从当前渲染值平滑过渡到目标值。
     *
     * @remarks
     * 这是只存在于 Cytoscape 视觉层的临时效果，不写 GraphData。
     *
     * 过渡的样式以 bypass 承载。
     *
     * bypass：
     * 是 Cytoscape 的逐元素内联样式
     * 它不属于样式表，而是叠加在样式表之上的单元素覆盖。
     * 过渡期间元素因此显示目标值；动画正常结束或被替换时，本层移除这层覆盖，
     * 元素回落到样式表定义的基础样式。
     *
     * 调用约定：
     * - 何时开始、何时换目标由调用方决定；
     * - 同一元素上属性重叠的过渡会被替换。
     * - 同一元素上属性不重叠的过渡可以并行，例如描边与尺寸同时变化。
     * - 一旦重叠，先停掉该元素上正在运行的动画、清掉旧临时样式，再从当前渲染值重新起步。
     * - 应在 `syncFromGraphData` 之前调用，使过渡起点仍是用户当前看到的旧样式。
     * - 未挂载、元素不在当前图中、或目标值与当前渲染值完全一致时静默跳过，不抛错。
     *
     * @param targets - 元素 ID 到目标样式的映射。键是 GraphData 中节点或边的 id
     * 即 NodeId / EdgeId，与 CyElements 中的 id 相同；
     * 值是 Cytoscape 样式名到样式值的对象，只列出要过渡的属性，未列出的保持原样。
     * @param options - 时长、缓动，以及正常结束后的回调
     *
     * @example
     * ```ts
     * // node-1 的尺寸过渡到 48 × 48，node-2 的描边过渡为橙色 2px
     * animateElementStyle(
     *     new Map([
     *         ['node-1', { width: 48, height: 48 }],
     *         ['node-2', { 'border-color': '#f97316', 'border-width': 2 }],
     *     ]),
     *     { durationMs: 100, easing: 'ease-out' },
     * )
     * ```
     */
    animateElementStyle(
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
        options?: ElementStyleAnimationOptions,
    ): void

    /**
     * 声明某 owner 施加的全部样式，一次调用给出完整集合。
     *
     * @remarks
     * 同一元素同一属性由最后声明它的 owner 覆盖；撤销后露出上一个声明，无人覆盖时移除该属性的内联样式。
     * 带 motion 且属性可插值时从当前渲染值过渡，其余情形立刻写入；补间结束不清理内联样式。
     * 整图重建后按声明顺序重放。未挂载或元素不在当前图中时静默。
     *
     * @param owner - 声明者标识
     * @param targets - 元素 ID 到样式属性值对象的完整映射；空映射撤销该 owner
     * @param motion - 本次声明的补间参数；缺省立刻写入
     *
     * @example
     * ```ts
     * // 悬停时声明红色描边，200ms 过渡过去
     * declareStyles(
     *     'delete',
     *     new Map([['node-1', { 'outline-color': '#f87171', 'outline-width': 4 }]]),
     *     { durationMs: 200, easing: 'ease-out' },
     * )
     *
     * // 另一个 owner 覆盖同一属性，撤销后露出 'delete' 的声明
     * declareStyles('collision', new Map([['node-1', { 'outline-color': '#3b82f6' }]]))
     * declareStyles('collision', new Map())
     *
     * // 声明空映射即撤销该 owner 的全部声明
     * declareStyles('delete', new Map())
     * ```
     */
    declareStyles(
        owner: string,
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
        motion?: StyleDeclarationMotion,
    ): void

    /**
     * 把某 owner 的一类视觉声明写入元素 class 表。
     *
     * @remarks
     * 只管理 class，不操作 position；与表里记录的现集合比较后增删。
     *
     * @param owner - 施加该 class 的工具
     * @param elementIds - 当前应携带该 class 的节点/边 ID
     * @param className - 要施加的 class 名
     */
    setOwnerClasses(owner: string, elementIds: readonly string[], className: string): void

    /**
     * 清除指定 owner 施加的全部 class（仅 class，不重置 position）。
     *
     * @remarks
     * 调用契约：
     * 1. 不操作 position，只移除 class。
     * 2. owner 无记录时静默返回。
     *
     * @param owner - 拥有者标识（如 'move'）
     */
    clearAllPreviews(owner: string): void

    /**
     * 将 DOM 元素锚定到指定 Cytoscape 元素（节点/边），跟随目标位移与画布平移缩放。
     *
     * @remarks
     * 委托 {@link attachElementPopper}，句柄契约见本目录 AGENTS.md。
     */
    attachPopper(elementId: string, contentEl: HTMLElement, options?: PopperAnchorOptions): PopperAnchorHandle

    /**
     * 查询模型坐标处的最近元素。
     *
     * @remarks
     * 入参已是模型坐标，直接交给 Cytoscape 的命中算法，它按元素模型位置比较距离。
     * 渲染器或其命中方法不可用时按空白处理，不抛错。
     *
     * @param modelPosition - 模型坐标
     * @returns 命中的节点 / 边（种类与 id 成对）；无命中时为 `{ kind: 'unknown' }`
     */
    resolveHit(modelPosition: Point): Hit

    /**
     * 把渲染坐标换算为模型坐标。
     *
     * @param position - 渲染坐标
     * @returns 同一位置在模型坐标系下的取值
     */
    toModelPosition(position: Point): Point

    /**
     * 读取当前缩放级别。
     *
     * @returns 未挂载时为 `1`
     */
    getZoom(): number

    /**
     * 读取缩放级别的截断范围。
     *
     * @returns 构造配置的 minZoom / maxZoom；未挂载时为 `null`
     */
    getZoomLimits(): { min: number; max: number } | null

    /**
     * 按渲染坐标位移平移视口。
     *
     * @param delta - 渲染坐标位移；未挂载时静默忽略
     */
    panBy(delta: Point): void

    /**
     * 缩放到指定级别。
     *
     * @param level - 目标级别，超出 Cytoscape 构造配置的范围时被截断
     * @param anchor - 缩放锚点（渲染坐标）；未挂载时静默忽略
     */
    zoomTo(level: number, anchor: Point): void
}

/**
 * 获取/创建 Cytoscape 渲染器运行时单例。
 *
 * @remarks
 * 调用契约：
 * 1. 首次调用必须传入 containerRef，后续调用可不传。
 * 2. mount() 必须在 onMounted 内显式调用，不在创建时自动挂载。
 * 3. class 只有元素 class 表一套机制：调用方声明“当前该带这个 class 的元素集合”，
 *    syncFromGraphData 末尾按元素 class 表重放。
 *
 * @param containerRef - 可选。首次调用时必须传入 Vue 模板中 cy 容器的 ref。
 *                       后续调用（无参）返回已创建的单例。
 */
export function useRenderer(containerRef?: Ref<HTMLElement | null>): RendererAPI {
    if (singleton) {
        return singleton
    }

    if (!containerRef) {
        throw new Error(
            '[useRenderer] First call must provide containerRef. ' +
                'Call useRenderer(cyContainer) from Graph.vue setup before tools access it.',
        )
    }

    // ── 闭包内部状态 ──

    /** Cytoscape 实例生命周期：mount() 创建，destroy() 置 null。 */
    let cy: Core | null = null

    /** 移除 search-focus 高亮的定时器。新调用先清旧定时器，保证同时最多一个高亮。 */
    let highlightClearTimer: ReturnType<typeof setTimeout> | null = null

    /** cyCanvas 格点背景层。destroy() 时置 null。 */
    let gridBackgroundLayer: ReturnType<Core['cyCanvas']> | null = null

    /** 各个工具独立拥有的元素 class 表：工具 → class 名 → 携带该 class 的元素 ID。 */
    const elementClassesByOwner = new Map<string, Map<string, Set<string>>>()

    /** 正在进行的临时样式动画：元素 ID → 过渡属性名 + 本次动画令牌（防止旧动画结束时误清新动画）。 */
    const activeStyleAnimations = new Map<string, ActiveStyleAnimation[]>()

    /** 样式声明表：owner → 完整声明；按 order 排序即同一元素上各 owner 的声明先后。 */
    const styleDeclarations = new Map<string, StyleDeclaration>()

    /** 声明次序计数：每次非空声明自增。 */
    let declarationOrder = 0

    /** 声明补间句柄：元素 ID → 属性名 → 动画；按属性单独停止，互不影响。 */
    const activeDeclarationAnimations = new Map<string, Map<string, cytoscape.AnimationManipulation>>()

    function mount(): void {
        const container = containerRef?.value
        if (!container) {
            return
        }

        cy = cytoscape({
            container,
            elements: [],
            style: createCytoscapeStyle(),
            layout: {
                name: 'preset', // 必须用 preset，避免自动布局覆盖 GraphData.position
            },
            userPanningEnabled: false,
            // 缩放同样关：滚轮经输入层调 zoomTo，Cy 原生处理器不参与
            userZoomingEnabled: false,
            minZoom: 0.2,
            maxZoom: 3,
            autoungrabify: true,
            /** 关掉 Cy 原生选中与原生框选：选中态由 class 表达，避免出现第二套选中真相。 */
            autounselectify: true,
            boxSelectionEnabled: false,
        })

        // 格点背景：cyCanvas 插件提供一张独立 canvas 层（canvas 默认全透明，本层只画圆点）。
        // zIndex 0 使其垫在 Cytoscape 主画布之下，格点从主画布透明像素中透出，不遮节点/边。
        gridBackgroundLayer = cy.cyCanvas({ zIndex: 0 })
        gridBackgroundLayer.getCanvas().style.pointerEvents = 'none' // 鼠标穿透到主画布，否则平移/点击会被本层挡住
        cy.on('render cyCanvas.resize', drawDotGrid) // 视口重绘或画布尺寸变化时重画，保证格点跟随视口对齐
        drawDotGrid() // 首次调用时，主动绘制一次格点背景
    }

    function destroy(): void {
        if (highlightClearTimer !== null) {
            clearTimeout(highlightClearTimer)
            highlightClearTimer = null
        }

        if (gridBackgroundLayer && cy) {
            cy.off('render cyCanvas.resize', drawDotGrid) // 先于 cy.destroy() 解绑：off 依赖存活的 cy
            gridBackgroundLayer = null
        }

        if (cy) {
            cy.destroy()
            cy = null
        }

        elementClassesByOwner.clear()
        activeStyleAnimations.clear()
        styleDeclarations.clear()
        activeDeclarationAnimations.clear()
    }

    function syncFromGraphData(graphData: GraphData): void {
        if (!cy) {
            return
        }

        const cyElements = mapGraphDataToCyElements(graphData)
        cy.json({ elements: cyElements })
        cy.resize()

        pruneOwnerClasses()
        replayOwnerClasses()
        pruneDeclaredStyles()
        replayDeclaredStyles()
    }

    // ── 视口定位 ──

    function centerOnElement(elementId: string): void {
        if (!cy) {
            return
        }

        const element = cy.getElementById(elementId)
        if (element.empty()) {
            return
        }

        cy.animate(
            {
                center: { eles: element },
                zoom: Math.max(cy.zoom(), 1),
            },
            {
                duration: 300,
            },
        )

        if (highlightClearTimer !== null) {
            clearTimeout(highlightClearTimer)
        }

        element.addClass('search-focus')
        highlightClearTimer = setTimeout(() => {
            element.removeClass('search-focus')
            highlightClearTimer = null
        }, 1200)
    }

    function getNodePosition(nodeId: string): NodePosition | null {
        if (!cy) {
            return null
        }

        const el = cy.getElementById(nodeId)
        if (el.length === 0) {
            return null
        }

        const pos = el.position()
        return { x: pos.x, y: pos.y }
    }

    function animateNodePosition(nodeId: string, from: NodePosition, to: NodePosition, durationMs: number): void {
        if (!cy) {
            return
        }

        const el = cy.getElementById(nodeId)
        if (el.length === 0) {
            return
        }

        settleAfterStop(nodeId)
        el.position(from)
        el.animate({ position: to }, { duration: durationMs, easing: 'ease-out' })
    }

    function stopNodeAnimation(nodeId: string): void {
        if (!cy) {
            return
        }

        settleAfterStop(nodeId)
    }

    function resetView(): void {
        if (!cy) {
            return
        }

        cy.animate(
            { pan: { x: 0, y: 0 }, zoom: 1 },
            {
                duration: 300,
            },
        )
    }

    function setOwnerClasses(owner: string, elementIds: readonly string[], className: string): void {
        if (!cy) {
            return
        }

        const byClass = elementClassesByOwner.get(owner) ?? new Map<string, Set<string>>() // Map.get() 无 get or create
        const previousIds = byClass.get(className) ?? new Set<string>()
        const nextIds = new Set(elementIds)

        for (const id of previousIds) {
            if (!nextIds.has(id)) {
                cy.getElementById(id).removeClass(className)
            }
        }
        for (const id of nextIds) {
            if (!previousIds.has(id)) {
                cy.getElementById(id).addClass(className)
            }
        }

        if (nextIds.size === 0) {
            byClass.delete(className)
            if (byClass.size === 0) {
                elementClassesByOwner.delete(owner)
            }
            return
        }

        byClass.set(className, nextIds)
        elementClassesByOwner.set(owner, byClass)
    }

    function clearAllPreviews(owner: string): void {
        if (!cy) {
            return
        }

        const byClass = elementClassesByOwner.get(owner)
        if (!byClass) {
            return
        }

        for (const [className, ids] of byClass) {
            for (const id of ids) {
                cy.getElementById(id).removeClass(className)
            }
        }

        elementClassesByOwner.delete(owner)
    }

    function declareStyles(
        owner: string,
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
        motion?: StyleDeclarationMotion,
    ): void {
        if (!cy) {
            return
        }

        const previous = computeEffectiveStyles() // 声明前的有效样式，用于求差异
        replaceDeclaration(owner, targets) // 整体替换该 owner 的声明
        applyDeclaredStyles(previous, computeEffectiveStyles(), motion) // 按新旧有效样式 diff 直接写入样式或补间
    }

    function attachPopper(
        elementId: string,
        contentEl: HTMLElement,
        options?: PopperAnchorOptions,
    ): PopperAnchorHandle {
        if (!cy) {
            return { update() {}, destroy() {} }
        }

        return attachElementPopper(cy, elementId, contentEl, options)
    }

    // ── 相机原语 ──

    function resolveHit(modelPosition: Point): Hit {
        const currentCy = cy
        if (!currentCy) {
            return { kind: 'unknown' }
        }

        const renderer = (currentCy as Core & { renderer?(): CyRendererHitTest | undefined }).renderer?.()
        if (!renderer || typeof renderer.findNearestElement !== 'function') {
            return { kind: 'unknown' }
        }

        const element = renderer.findNearestElement(modelPosition.x, modelPosition.y, true, false)
        if (!element) {
            return { kind: 'unknown' }
        }

        return element.isNode() ? { kind: 'node', id: element.id() } : { kind: 'edge', id: element.id() }
    }

    function toModelPosition(position: Point): Point {
        const currentCy = cy
        return currentCy ? cyCoords.toModelPosition(position, currentCy.pan(), currentCy.zoom()) : position
    }

    function getZoom(): number {
        return cy ? cy.zoom() : 1
    }

    function getZoomLimits(): { min: number; max: number } | null {
        return cy ? { min: cy.minZoom(), max: cy.maxZoom() } : null
    }

    function panBy(delta: Point): void {
        cy?.panBy(delta)
    }

    function zoomTo(level: number, anchor: Point): void {
        cy?.zoom({ level, renderedPosition: anchor })
    }

    // ── 私有辅助：临时样式动画 ──

    /**
     * 把目标样式从当前渲染值过渡过去；数值与当前相等时不重复动画。
     *
     * @remarks
     * 同一元素上属性互不重叠的动画可以并行（例如起点描边与尺寸变化）；
     * 属性重叠时停掉该元素的全部动画、清掉旧临时样式，再从当前值重新过渡。
     */
    function animateElementStyle(
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
        options: ElementStyleAnimationOptions = {},
    ): void {
        if (!cy) {
            return
        }

        for (const [id, target] of targets) {
            const element = cy.getElementById(id)
            if (element.length === 0) {
                activeStyleAnimations.delete(id)
                continue
            }

            const changed = collectChangedStyle(element, target)
            if (changed === null) {
                continue
            }

            const changedNames = Object.keys(changed)
            let records = activeStyleAnimations.get(id) ?? []
            if (records.some((record) => recordsOverlap(record.names, changedNames))) {
                settleAfterStop(id)
                records = []
            }

            const token = Symbol(id)
            records.push({ names: changedNames, token, onComplete: options.onComplete })
            activeStyleAnimations.set(id, records)
            element.animate(
                { style: changed },
                {
                    duration: options.durationMs,
                    easing: options.easing,
                    queue: false,
                    complete: () => finishStyleAnimation(id, token),
                },
            )
        }
    }

    /** 两组样式属性是否有交集。 */
    function recordsOverlap(left: readonly string[], right: readonly string[]): boolean {
        return left.some((name) => right.includes(name))
    }

    /** 过滤出与当前渲染值不同的样式项；全部相同则返回 null。 */
    function collectChangedStyle(
        element: ReturnType<Core['getElementById']>,
        target: Readonly<Record<string, number | string>>,
    ): Record<string, number | string> | null {
        const changed: Record<string, number | string> = {}

        for (const [property, value] of Object.entries(target)) {
            if (typeof value === 'number' && element.numericStyle(property) === value) {
                continue
            }
            changed[property] = value
        }

        return Object.keys(changed).length === 0 ? null : changed
    }

    /** 临时样式动画结束：仅移除本次动画负责的属性，不碰同元素上的其他动画。 */
    function finishStyleAnimation(id: string, token: symbol): void {
        const records = activeStyleAnimations.get(id)
        const record = records?.find((item) => item.token === token)
        if (!records || !record) return

        const remaining = records.filter((item) => item.token !== token)
        if (remaining.length === 0) {
            activeStyleAnimations.delete(id)
        } else {
            activeStyleAnimations.set(id, remaining)
        }

        record.onComplete?.()
        if (!cy) return

        const element = cy.getElementById(id)
        if (element.length === 0) return
        settleStyles(element, declaredStylesFor(id), record.names)
    }

    /** 属性收尾：names 中被声明撑住的写回声明值，其余移除内联样式。 */
    function settleStyles(
        element: ReturnType<Core['getElementById']>,
        declared: Record<string, number | string>,
        names: readonly string[],
    ): void {
        const removable: string[] = []

        for (const name of new Set(names.map(normalizeStyleName))) {
            const declaredValue = declared[name]
            if (declaredValue === undefined) {
                removable.push(name)
            } else {
                element.style(name, declaredValue) // 动画终值盖住了声明值，写回
            }
        }

        if (removable.length > 0) {
            element.removeStyle(removable.join(' '))
        }
    }

    /**
     * 停掉元素上的全部动画，并让样式声明重新撑住内联样式。
     *
     * @remarks
     * element.stop() 不触发完成回调：临时动画记录与声明补间句柄必须在此丢弃，
     * 否则陈旧记录会让该属性此后的撤销一直跳过内联样式清理。
     */
    function settleAfterStop(id: string): void {
        const records = activeStyleAnimations.get(id) ?? []
        activeStyleAnimations.delete(id)
        activeDeclarationAnimations.delete(id)

        const currentCy = cy
        if (!currentCy) {
            return
        }

        const element = currentCy.getElementById(id)
        if (element.length === 0) {
            return
        }

        element.stop()

        const declared = declaredStylesFor(id)
        // 声明值整体写回：被停掉的补间可能停在中间值
        // 临时动画负责的属性若无声明撑住，即为残留
        settleStyles(element, declared, [...Object.keys(declared), ...records.flatMap((record) => record.names)])
    }

    // ── 私有辅助：样式声明表 ──

    /** 按声明先后合并出每个元素的有效样式：后声明的同名属性覆盖前者。 */
    function computeEffectiveStyles(): Map<string, Record<string, number | string>> {
        const effective = new Map<string, Record<string, number | string>>()
        for (const declaration of orderedDeclarations()) {
            for (const [id, styles] of declaration.targets) {
                effective.set(id, { ...effective.get(id), ...styles })
            }
        }
        return effective
    }

    /** 按 order 升序取全部声明。 */
    function orderedDeclarations(): StyleDeclaration[] {
        return [...styleDeclarations.values()].sort((left, right) => left.order - right.order)
    }

    /** 一次调用替换该 owner 的完整声明；空映射即撤销。 */
    function replaceDeclaration(
        owner: string,
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
    ): void {
        if (targets.size === 0) {
            styleDeclarations.delete(owner)
            return
        }

        const copy = new Map<string, Readonly<Record<string, number | string>>>()
        for (const [id, styles] of targets) {
            const normalized: Record<string, number | string> = {}
            for (const [name, value] of Object.entries(styles)) {
                normalized[normalizeStyleName(name)] = value
            }
            copy.set(id, normalized)
        }
        styleDeclarations.set(owner, { order: ++declarationOrder, targets: copy })
    }

    /** 把有效样式写到元素上：变化或缺省 motion 时立刻写，可插值属性带 motion 时补间。 */
    function applyDeclaredStyles(
        previous: Map<string, Record<string, number | string>>,
        next: Map<string, Record<string, number | string>>,
        motion?: StyleDeclarationMotion,
    ): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        const propertyTable = currentCy.style() as unknown as CyStylePropertyTable

        for (const id of new Set([...previous.keys(), ...next.keys()])) {
            const element = currentCy.getElementById(id)
            if (element.length === 0) {
                continue
            }

            const before = previous.get(id) ?? {}
            const after = next.get(id) ?? {}

            for (const name of Object.keys(before)) {
                if (name in after) {
                    continue
                }
                stopDeclarationAnimation(id, name)
                element.removeStyle(name)
            }

            for (const [name, value] of Object.entries(after)) {
                if (before[name] === value) {
                    continue
                }
                stopDeclarationAnimation(id, name)
                if (motion && isInterpolableStyle(propertyTable, name)) {
                    startDeclarationAnimation(id, name, value, motion, element)
                } else {
                    element.style(name, value)
                }
            }
        }
    }

    /** 停掉某属性上的声明补间，保留当前内联样式作为下次补间的起点。 */
    function stopDeclarationAnimation(id: string, name: string): void {
        const animations = activeDeclarationAnimations.get(id)
        const animation = animations?.get(name)
        if (!animations || !animation) {
            return
        }
        animation.stop()
        animations.delete(name)
        if (animations.size === 0) {
            activeDeclarationAnimations.delete(id)
        }
    }

    /** 逐属性启动补间：起点由 Cytoscape 从当前渲染值读取，结束后内联样式保留。 */
    function startDeclarationAnimation(
        id: string,
        name: string,
        value: number | string,
        motion: StyleDeclarationMotion,
        element: ReturnType<Core['getElementById']>,
    ): void {
        const animation = (element as unknown as CyElementAnimation).animation({
            style: { [name]: value },
            duration: motion.durationMs,
            easing: motion.easing,
        })
        animation.play()

        const animations = activeDeclarationAnimations.get(id) ?? new Map<string, cytoscape.AnimationManipulation>()
        animations.set(name, animation)
        activeDeclarationAnimations.set(id, animations)
    }

    /** 按 Cytoscape 的属性类型判定可插值性：数值与颜色可插值。 */
    function isInterpolableStyle(propertyTable: CyStylePropertyTable, name: string): boolean {
        const property = propertyTable.properties[name]
        const type = property?.type ?? property?.pointsTo?.type
        return Boolean(type && (type.number || type.color))
    }

    /** 某元素当前的有效声明值：按声明先后合并，后声明覆盖先声明。 */
    function declaredStylesFor(id: string): Record<string, number | string> {
        const styles: Record<string, number | string> = {}
        for (const declaration of orderedDeclarations()) {
            const declared = declaration.targets.get(id)
            if (declared) {
                Object.assign(styles, declared)
            }
        }
        return styles
    }

    /** 统一属性名为 Cytoscape 的连字符形式，保证不同拼写的同名属性可以互相覆盖。 */
    function normalizeStyleName(name: string): string {
        return name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
    }

    /** 修剪声明表中已不在当前图的元素 ID。 */
    function pruneDeclaredStyles(): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        for (const [owner, declaration] of styleDeclarations) {
            // targets 是 replaceDeclaration 自建的副本，可就地改写
            // 将来若直接把调用方的 Map 放进声明表，这层前提就不成立
            for (const id of declaration.targets.keys()) {
                if (currentCy.getElementById(id).length === 0) {
                    declaration.targets.delete(id)
                }
            }

            if (declaration.targets.size === 0) {
                styleDeclarations.delete(owner)
            }
        }
    }

    /** 按声明顺序立刻重写样式：整图重建会抹掉元素上的内联样式。 */
    function replayDeclaredStyles(): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        activeDeclarationAnimations.clear() // cy.json 替换了元素，旧补间句柄已失效
        for (const declaration of orderedDeclarations()) {
            for (const [id, styles] of declaration.targets) {
                const element = currentCy.getElementById(id)
                if (element.length === 0) {
                    continue
                }
                for (const [name, value] of Object.entries(styles)) {
                    element.style(name, value)
                }
            }
        }
    }

    // ── 私有辅助：元素 class 表 ──

    /**
     * 修剪元素 class 表中已不在当前图的元素 ID。
     *
     * @remarks
     * 整图重建后旧元素被丢弃，其 ID 留在元素 class 表里会让重放与 diff 反复指向不存在的元素。
     */
    function pruneOwnerClasses(): void {
        if (!cy) {
            return
        }

        for (const [owner, byClass] of elementClassesByOwner) {
            for (const [className, ids] of byClass) {
                for (const id of ids) {
                    if (cy.getElementById(id).length === 0) {
                        ids.delete(id)
                    }
                }

                if (ids.size === 0) {
                    byClass.delete(className)
                }
            }

            if (byClass.size === 0) {
                elementClassesByOwner.delete(owner)
            }
        }
    }

    /** 按元素 class 表重新施加全部 class：整图重建会抹掉元素上的全部 class。 */
    function replayOwnerClasses(): void {
        if (!cy) {
            return
        }

        for (const byClass of elementClassesByOwner.values()) {
            for (const [className, ids] of byClass) {
                for (const id of ids) {
                    cy.getElementById(id).addClass(className)
                }
            }
        }
    }

    // ── 私有辅助：格点背景 ──

    /**
     * 在 canvas overlay 上绘制离散格点背景。
     *
     * @remarks
     * 格点间距取 DEFAULT_LAYOUT_PARAMETERS.unitDistance。
     */
    function drawDotGrid(): void {
        if (!gridBackgroundLayer || !cy) {
            return
        }

        const ctx = gridBackgroundLayer.getCanvas().getContext('2d')
        if (!ctx) {
            return
        }

        // 清除上一帧
        gridBackgroundLayer.resetTransform(ctx)
        gridBackgroundLayer.clear(ctx)

        // 切换到模型坐标系（自动跟随 zoom / pan）
        gridBackgroundLayer.setTransform(ctx)

        const unitDistance = DEFAULT_LAYOUT_PARAMETERS.unitDistance
        const dotRadius = 1.4 // 模型空间圆点半径，zoom 为 1 时对应 1.4 CSS px

        // 可视范围（模型坐标）
        const extent = cy.extent()

        const startX = Math.floor(extent.x1 / unitDistance) * unitDistance
        const startY = Math.floor(extent.y1 / unitDistance) * unitDistance
        const endX = Math.ceil(extent.x2 / unitDistance) * unitDistance
        const endY = Math.ceil(extent.y2 / unitDistance) * unitDistance
        ctx.fillStyle = 'rgba(100, 116, 139, 0.22)'
        for (let x = startX; x <= endX; x += unitDistance) {
            for (let y = startY; y <= endY; y += unitDistance) {
                ctx.beginPath()
                ctx.arc(x, y, dotRadius, 0, 2 * Math.PI)
                ctx.fill()
            }
        }
    }

    const api: RendererAPI = {
        mount,
        destroy,
        syncFromGraphData,
        centerOnElement,
        resetView,
        getNodePosition,
        animateNodePosition,
        stopNodeAnimation,
        animateElementStyle,
        declareStyles,
        setOwnerClasses,
        clearAllPreviews,
        attachPopper,
        resolveHit,
        toModelPosition,
        getZoom,
        getZoomLimits,
        panBy,
        zoomTo,
    }

    singleton = api
    return api
}

/** `ele.animation()` 未挂在集合类型上，只声明本文件用到的形状。 */
interface CyElementAnimation {
    animation(options: cytoscape.ElementAnimateOptionsBase): cytoscape.AnimationManipulation
}

/** 样式表的属性类型表是同时以属性名为键的数组，只声明本文件用到的形状。 */
interface CyStylePropertyTable {
    properties: Record<string, { type?: CyStylePropertyType; pointsTo?: { type?: CyStylePropertyType } } | undefined>
}

interface CyStylePropertyType {
    number?: boolean
    color?: boolean
}

/** `cy.renderer()` 与 `findNearestElement` 不在 Cytoscape 的公开类型里，只声明本文件用到的形状。 */
interface CyRendererHitTest {
    findNearestElement(
        x: number,
        y: number,
        interactiveElementsOnly: boolean,
        isTouch: boolean,
    ): CyHitElement | undefined
}

interface CyHitElement {
    isNode(): boolean
    id(): string
}
