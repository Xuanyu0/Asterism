/**
 * 说明：
 *
 *     Cytoscape 渲染运行时单例 composable：负责实例生命周期、GraphData → 画布同步
 *     与视觉层操作。是 GraphData 的只读投影——不持有、不修改 GraphData，不访问
 *     graph_store / useCanvasFocus，Cytoscape 不是事实源。
 *
 * 调用契约：
 *
 *     1. 首次调用必须传 containerRef 创建单例；后续调用不传参，返回同一实例。
 *     2. syncFromGraphData 是唯一接收 GraphData 的入口，仅做映射，不落任何状态。
 */

import cytoscape from 'cytoscape'
import cytoscapeCanvas from 'cytoscape-canvas'
import type { Core } from 'cytoscape'
import type { Ref } from 'vue'

import type { GraphData, NodePosition } from '@my-project/graph-engine'
import { DEFAULT_LAYOUT_PARAMETERS } from '@my-project/graph-engine'

import type { HitProbe, Point } from '@/input/types'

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

/**
 * 说明：
 *
 *     useRenderer 返回的 API 接口。
 *
 * 调用契约：
 *
 *     1. 所有方法在 composable 闭包内访问私有 cy。
 *     2. 外部无法通过此 API 获取裸 Cytoscape 实例。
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
     * 销毁当前 Cytoscape 实例并释放全部资源：格点层、定时器与元素 class 表。
     *
     * @remarks
     * 组件卸载前必须调用。
     */
    destroy(): void

    /**
     * 将 GraphData 重新映射为 CyElements 并整体注入。
     *
     * @remarks
     * 未挂载时静默返回。整图重建会清空元素上的全部 class，故末尾按元素 class 表重放一遍；
     * 元素 class 表中已不在新图里的元素 ID 同时被修剪掉。
     *
     * @param graphData - 当前 GraphData（来自 `graphStore.graphView`）
     */
    syncFromGraphData(graphData: GraphData): void

    /**
     * 说明：
     *
     *     将视口动画移动到指定元素，并施加短暂高亮提示。
     *
     * 调用契约：
     *
     *     1. 只操作 Cytoscape 视口与样式 class，不触碰 GraphData。
     *     2. 高亮 1.2s 后自动移除。
     *     3. 当前缩放级别低于 1 时提升到 1，保证目标元素清晰可辨。
     *
     * 参数：
     *
     *     elementId — 目标节点/边的 ID，与 CyElements 中的 id 一致。
     */
    centerOnElement(elementId: string): void

    /**
     * 说明：
     *
     *     将视口复位到原点（pan = (0,0)，zoom = 1）。
     *
     * @remarks
     * 只操作 Cytoscape 视口，不触碰 GraphData。提供动画过渡以平滑回到
     * 默认视角，供用户丢失节点时找回默认视野。
     */
    resetView(): void

    /**
     * 说明：
     *
     *     获取节点的当前视觉位置。
     *
     * 调用契约：
     *
     *     1. 只读取 Cy 视觉层的当前坐标，而非 GraphData 中持久化的坐标。
     *
     * 参数：
     *
     *     nodeId — 目标节点 ID
     */
    getNodePosition(nodeId: string): NodePosition | null

    /**
     * 把「该 owner 的这一类视觉当前就该是这些元素」写入元素 class 表，与元素 class 表现状 diff 后增删 class。
     *
     * @remarks
     * 1. 只管理 class，不操作 position。
     * 2. 同一 owner + className 的旧集合被整体替换（未出现在 `elementIds` 中的旧元素被移除 class）。
     * 3. 传空数组即清除该类视觉。
     *
     * @param owner — 施加该 class 的工具
     * @param elementIds — 当前应携带该 class 的节点/边 ID
     * @param className — 要施加的 class 名（需要存在于`cy_style.ts`）
     */
    setOwnerClasses(owner: string, elementIds: readonly string[], className: string): void

    /**
     * 说明：
     *
     *     清除指定 owner 施加的全部 class（仅 class，不重置 position）。
     *
     * 调用契约：
     *
     *     1. 不操作 position，只移除 class。
     *     2. owner 无记录时静默返回。
     *
     * 参数：
     *
     *     owner — 拥有者标识（如 'move'）
     */
    clearAllPreviews(owner: string): void

    /**
     * 将 DOM 元素锚定到指定 Cytoscape 元素（节点/边），跟随目标位移与画布平移缩放。
     *
     * @remarks
     * 委托 {@link attachElementPopper}。调用契约：
     * - cy 未挂载或目标元素不存在时返回 no-op 句柄（update/destroy 空实现），不抛错
     * - 调用方必须持有返回句柄，并在关闭 / 切换目标 / 卸载时调 destroy——否则监听泄漏
     * - 节点锚定包围盒中心，边锚定包围盒中心（即中点）
     *
     * @param elementId - 目标节点/边的 ID
     * @param contentEl - 被锚定的 DOM 元素
     * @param options - 透传给 floating-ui 的选项（placement / strategy / middleware）
     * @returns 可重算的锚定句柄 { update, destroy }
     */
    attachPopper(elementId: string, contentEl: HTMLElement, options?: PopperAnchorOptions): PopperAnchorHandle

    /**
     * 查询容器局部坐标下方的最近元素。
     *
     * @remarks
     * 坐标先经 {@link toModelPosition} 逆变换再交给 Cytoscape 的命中算法——它按元素模型位置比较距离。
     * 渲染器或其命中方法不可用时按空白处理，不抛错。
     *
     * @param position - 容器局部像素坐标
     * @returns 命中的节点 / 边与其 ID；无命中时为 `{ hit: 'none' }`
     */
    resolveHit(position: Point): HitProbe

    /**
     * 把容器局部坐标换算为模型坐标。
     *
     * @remarks
     * 读取当前 pan / zoom 求逆变换；与 {@link getZoom} / {@link panBy} / {@link zoomTo} 同为挂载后可用的相机原语，由工具层在挂载后取用。
     *
     * @param position - 容器局部像素坐标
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
     * 按容器局部位移平移视口。
     *
     * @param delta - 容器局部像素位移；未挂载时静默忽略
     */
    panBy(delta: Point): void

    /**
     * 缩放到指定级别。
     *
     * @param level - 目标级别，超出 Cytoscape 构造配置的范围时被截断
     * @param anchor - 缩放锚点（容器局部坐标）；未挂载时静默忽略
     */
    zoomTo(level: number, anchor: Point): void
}

/**
 * 说明：
 *
 *     获取/创建 Cytoscape 渲染器运行时单例。
 *
 * 调用契约：
 *
 *     1. 首次调用必须传入 containerRef，后续调用可不传。
 *     2. mount() 必须在 onMounted 内显式调用，不在创建时自动挂载。
 *     3. class 只有元素 class 表一套机制：调用方声明「当前该带这个 class 的元素集合」，
 *        syncFromGraphData 末尾按元素 class 表重放。
 *
 * 参数：
 *
 *     containerRef — 可选。首次调用时必须传入 Vue 模板中 cy 容器的 ref。
 *                    后续调用（无参）返回已创建的单例。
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
            // 缩放同样关：滚轮经输入层调 zoomTo，Cy 原生处理器不再参与
            userZoomingEnabled: false,
            minZoom: 0.2,
            maxZoom: 3,
            autoungrabify: true,
            /** 关掉 Cy 原生选中与原生框选：选中态由 class 表达，避免出现第二套选中真相。 */
            autounselectify: true,
            boxSelectionEnabled: false,
        })

        // 格点背景：cyCanvas 插件提供一张独立 canvas 层（canvas 默认全透明，本层只画圆点）。
        // zIndex 0 使其垫在 Cytoscape 主画布之下——格点从主画布透明像素中透出，不遮节点/边。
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

    function resolveHit(position: Point): HitProbe {
        const currentCy = cy
        if (!currentCy) {
            return { hit: 'none' }
        }

        const renderer = (currentCy as Core & { renderer?(): CyRendererHitTest | undefined }).renderer?.()
        if (!renderer || typeof renderer.findNearestElement !== 'function') {
            return { hit: 'none' }
        }

        const model = cyCoords.toModelPosition(position, currentCy.pan(), currentCy.zoom())
        const element = renderer.findNearestElement(model.x, model.y, true, false)
        if (!element) {
            return { hit: 'none' }
        }

        return element.isNode() ? { hit: 'node', targetId: element.id() } : { hit: 'edge', targetId: element.id() }
    }

    function toModelPosition(position: Point): Point {
        const currentCy = cy
        return currentCy ? cyCoords.toModelPosition(position, currentCy.pan(), currentCy.zoom()) : position
    }

    function getZoom(): number {
        return cy ? cy.zoom() : 1
    }

    function panBy(delta: Point): void {
        cy?.panBy(delta)
    }

    function zoomTo(level: number, anchor: Point): void {
        cy?.zoom({ level, renderedPosition: anchor })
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
     * 说明：
     *
     *     在 canvas overlay 上绘制离散格点背景。
     *     格点间距 = DEFAULT_LAYOUT_PARAMETERS.unitDistance。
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
        const dotRadius = 1.4 // 模型空间圆点半径，zoom=1 时对应 1.4 CSS px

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
                // 画圆周
                ctx.arc(x, y, dotRadius, 0, 2 * Math.PI)
                // 给圆填色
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
        setOwnerClasses,
        clearAllPreviews,
        attachPopper,
        resolveHit,
        toModelPosition,
        getZoom,
        panBy,
        zoomTo,
    }

    singleton = api
    return api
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
