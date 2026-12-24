/**
 * Cytoscape 渲染运行时单例 composable。
 *
 * @remarks
 * 调用契约：
 * 首次调用必须传 containerRef 创建单例；后续调用不传参返回同一实例，传入新 ref 则重绑容器。
 */

import cytoscape from 'cytoscape'
import cytoscapeCanvas from 'cytoscape-canvas'
import { isRef } from 'vue'
import type { Core } from 'cytoscape'
import type { Ref } from 'vue'

import type { GraphData, NodePosition } from '@my-project/graph-engine'
import { DEFAULT_LAYOUT_PARAMETERS } from '@my-project/graph-engine'

import type { Hit, Point } from '@/input/types'

import * as cyCoords from './utils/cy_coords'
import { mapGraphDataToCyElements } from './utils/mapper-utils/cy_element_mapper'
import { createCytoscapeStyle } from './cy_style'
import { attachElementPopper, registerPopperExtension } from './cy_popper'
import { createLabelOverlay } from './label_overlay'

import type { CyElements } from './utils/mapper-utils/cy_element_mapper'
import type { PopperAnchorHandle, PopperAnchorOptions } from './cy_popper'
import type { LabelOverlay } from './label_overlay'

// 注册 cytoscape-canvas 扩展（用于格点背景）
cytoscape.use(cytoscapeCanvas)

// 注册 cytoscape-popper 扩展（浮空窗锚定；v4 必须在任意 ele.popper() 调用前注册）
registerPopperExtension()

// 模块级 renderer 单例引用
let singleton: RendererAPI | null = null

/** 渲染层可接受的容器来源：元素本身，或 Vue 模板 ref。 */
type RendererContainer = HTMLElement | Ref<HTMLElement | null> | null

/** 最近一次绑定的容器来源；每次 useRenderer(ref) 或 mount(container) 重绑。 */
let boundContainer: RendererContainer | undefined

/** 格点分批填充的每批圆点数（性能：限制单条 canvas 路径规模）。 */
const DOT_GRID_BATCH_SIZE = 1024

/** 某 owner 最近一次的完整样式声明，以及它在声明序列中的次序。 */
interface StyleDeclaration {
    order: number
    targets: Map<string, Readonly<Record<string, number | string>>>
}

/** 最近一次同步到 Cytoscape 的元素快照：下次同步据此只更新变化字段。 */
interface SyncedElementSnapshot {
    group: 'nodes' | 'edges'
    data: Record<string, unknown>
    position?: NodePosition
    classes: string
}

/** 声明内补间的动效参数。 */
export interface StyleDeclarationMotion {
    /** 时长（毫秒）。 */
    durationMs: number
    /** 缓动。 */
    easing: cytoscape.Css.TransitionTimingFunction
}

/**
 * useRenderer 返回的 API 接口。
 *
 * @remarks
 * 外部无法通过此 API 获取裸 Cytoscape 实例。
 */
interface RendererAPI {
    /**
     * 创建 Cytoscape 实例并挂载到 DOM 容器，绑定公式标签浮层与格点层。
     * 初始 elements 为空，真实图元素由 {@link syncFromGraphData} 注入。
     *
     * @remarks
     * 每次挂载先重绑容器：传入元素或 ref 时以它为准，否则读取最近一次 useRenderer 绑定的 ref。
     * 已有实例先销毁再重建，避免同容器叠加画布；容器缺失时静默返回。
     * 相机不接受 Cytoscape 的原生平移与缩放：二者在初始化即关闭；平移中键由调用方的相机能力驱动，缩放经 {@link zoomTo}。
     *
     * @param container - 可选；本次挂载使用的容器，缺省沿用最近绑定的 ref
     */
    mount(container?: RendererContainer): void

    /**
     * 销毁当前 Cytoscape 实例并释放全部资源：公式标签浮层、格点层、样式声明表与声明补间句柄。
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
     * 将视口动画移动到指定元素。
     *
     * @remarks
     * 只做相机动画；定位提示由调用方自行声明视觉效果。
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
     * 把节点瞬时放到指定视觉位置。
     *
     * @remarks
     * 只写 Cytoscape 的视觉坐标，不写 GraphData，也不做动画。
     * 未挂载或节点不在当前渲染中时静默。
     *
     * @param nodeId - 目标节点 ID
     * @param position - 目标模型坐标
     */
    setNodePosition(nodeId: string, position: NodePosition): void

    /**
     * 声明某 owner 施加的全部样式，一次调用给出完整集合。
     *
     * @remarks
     * 同一元素同一属性由最后声明它的 owner 覆盖；撤销后露出上一个声明，无人覆盖时移除该属性的内联样式。
     * 带 motion 且属性可插值时从当前渲染值过渡，其余情形立刻写入；补间结束不清理内联样式。
     * 整图同步后按声明顺序重放，仍有存活补间的属性由补间播到终值。未挂载或元素不在当前图中时静默。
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
     * 把模型坐标换算为渲染坐标。
     *
     * @param position - 模型坐标
     * @returns 同一位置在渲染坐标系下的取值
     */
    toRenderedPosition(position: Point): Point

    /**
     * 订阅视口变化（平移 / 缩放 / 画布尺寸变化）。
     *
     * @param listener - 每次变化后调用的回调
     * @returns 取消订阅函数；未挂载时返回空函数
     */
    onViewportChange(listener: () => void): () => void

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
 * 1. 首次调用必须传入 containerRef，后续调用可不传；每次传入新 ref 都会重绑当前容器，供组件重挂载。
 * 2. mount() 必须在 onMounted 内显式调用，不在创建时自动挂载。
 * 3. 样式只有声明表一套机制：调用方声明“当前该有哪些属性值”，
 *    syncFromGraphData 末尾按声明顺序重放。
 *
 * @param containerRef - 可选。首次调用时必须传入 Vue 模板中 cy 容器的 ref。
 *                       后续调用（无参）返回已创建的单例；传入新 ref 时重绑容器。
 */
export function useRenderer(containerRef?: Ref<HTMLElement | null>): RendererAPI {
    if (containerRef) {
        boundContainer = containerRef
    }

    if (singleton) {
        return singleton
    }

    if (!boundContainer) {
        throw new Error(
            '[useRenderer] First call must provide containerRef. ' +
                'Call useRenderer(cyContainer) from Graph.vue setup before tools access it.',
        )
    }

    // ── 闭包内部状态 ──

    /** Cytoscape 实例生命周期：mount() 创建，destroy() 置 null。 */
    let cy: Core | null = null

    /** cyCanvas 格点背景层。destroy() 时置 null。 */
    let gridBackgroundLayer: ReturnType<Core['cyCanvas']> | null = null

    /** 格点层是否需要在本帧重画：性能：同一帧的 zoom+pan 等多次事件只画一次。 */
    let gridDirty = false

    /** 公式标签浮层。destroy() 时置 null。 */
    let labelOverlay: LabelOverlay | null = null

    /** 上次同步到 Cytoscape 的元素快照：元素 ID → 数据 / 位置 / 类名。 */
    const syncedElements = new Map<string, SyncedElementSnapshot>()

    /** 样式声明表：owner → 完整声明；按 order 排序即同一元素上各 owner 的声明先后。 */
    const styleDeclarations = new Map<string, StyleDeclaration>()

    /** 按声明顺序合并出的每元素有效样式：元素 ID → 属性名 → 值。 */
    const effectiveStyles = new Map<string, Record<string, number | string>>()

    /** 已把当前有效样式写到元素上的元素 ID；同步后只补写未记录元素，避免每帧重放。 */
    const appliedStyleIds = new Set<string>()

    /** 样式属性名归一化缓存：原名 → Cytoscape 的连字符形式，避免逐帧重复正则替换。 */
    const normalizedStyleNames = new Map<string, string>()

    /** 声明次序计数：每次非空声明自增。 */
    let declarationOrder = 0

    /** 声明补间句柄：元素 ID → 属性名 → 动画；按属性单独停止，互不影响。 */
    const activeDeclarationAnimations = new Map<string, Map<string, cytoscape.AnimationManipulation>>()

    function mount(container?: RendererContainer): void {
        if (container !== undefined) {
            boundContainer = container
        }

        const hostElement = resolveRendererContainer(container !== undefined ? container : boundContainer)
        if (!hostElement) {
            return
        }

        // 重挂载 / 连续 mount：先销毁旧实例，避免同容器叠加画布
        if (cy) {
            destroy()
        }

        cy = cytoscape({
            container: hostElement,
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
            pixelRatio: 2, // 固定 2 倍像素密度以拉近 canvas 标签与 DOM 标签的清晰度
            autoungrabify: true,
            /** 关掉 Cy 原生选中与原生框选：选中态由效果声明表达，避免出现第二套选中真相。 */
            autounselectify: true,
            boxSelectionEnabled: false,
        })

        cy.resize() // 性能：仅挂载时兜底一次；同步路径不调用，避免每帧清容器几何缓存与重算画布尺寸
        snapshotCurrentElements()
        labelOverlay = createLabelOverlay(cy)

        // 格点背景：cyCanvas 插件提供一张独立 canvas 层（canvas 默认全透明，本层只画圆点）。
        // zIndex 0 使其垫在 Cytoscape 主画布之下，格点从主画布透明像素中透出，不遮节点/边。
        gridBackgroundLayer = cy.cyCanvas({ zIndex: 0 })
        gridBackgroundLayer.getCanvas().style.pointerEvents = 'none' // 鼠标穿透到主画布，否则平移/点击会被本层挡住
        cy.on('pan zoom resize cyCanvas.resize', markDotGridDirty) // 性能：事件只置脏，同帧统一重画一次
        cy.on('render', flushDotGrid)
        gridDirty = false
        drawDotGrid() // 首次调用时，主动绘制一次格点背景
    }

    function destroy(): void {
        if (labelOverlay) {
            labelOverlay.destroy() // 先于 cy.destroy()：off 依赖存活的 cy
            labelOverlay = null
        }

        if (gridBackgroundLayer && cy) {
            cy.off('pan zoom resize cyCanvas.resize', markDotGridDirty) // 先于 cy.destroy() 解绑：off 依赖存活的 cy
            cy.off('render', flushDotGrid)
            gridBackgroundLayer = null
        }
        gridDirty = false

        if (cy) {
            cy.destroy()
            cy = null
        }

        syncedElements.clear()
        styleDeclarations.clear()
        effectiveStyles.clear()
        appliedStyleIds.clear()
        activeDeclarationAnimations.clear()
    }

    function syncFromGraphData(graphData: GraphData): void {
        if (!cy) {
            return
        }

        applyCyElements(mapGraphDataToCyElements(graphData))

        pruneDeclaredStyles()
        replayDeclaredStyles()
        labelOverlay?.sync()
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

    function setNodePosition(nodeId: string, position: NodePosition): void {
        if (!cy) {
            return
        }

        const el = cy.getElementById(nodeId)
        if (el.length === 0) {
            return
        }

        el.position(position)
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

    function declareStyles(
        owner: string,
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
        motion?: StyleDeclarationMotion,
    ): void {
        if (!cy) {
            return
        }

        const normalized = normalizeTargets(targets)
        const previousDeclaration = styleDeclarations.get(owner)
        if (normalized.size === 0 && !previousDeclaration) {
            return
        }

        const changed = collectChangedIds(normalized, previousDeclaration)
        const previous = snapshotEffectiveStyles(changed) // 声明前的有效样式，用于求差异
        replaceDeclaration(owner, normalized) // 整体替换该 owner 的声明
        if (changed.size === 0) {
            return
        }
        recomputeEffectiveStyles(changed) // 只重算受影响元素的有效样式
        applyDeclaredStyles(previous, snapshotEffectiveStyles(changed), motion) // 按新旧有效样式 diff 直接写入样式或补间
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

    function toRenderedPosition(position: Point): Point {
        const currentCy = cy
        return currentCy ? cyCoords.toRenderedPosition(position, currentCy.pan(), currentCy.zoom()) : position
    }

    function onViewportChange(listener: () => void): () => void {
        const currentCy = cy
        if (!currentCy) return () => {}

        const handler = (): void => listener()
        currentCy.on('pan zoom resize', handler)
        return () => {
            currentCy.off('pan zoom resize', handler)
        }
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

    // ── 私有辅助：图同步投影 ──

    /** 以创建时实例内已有元素建立同步快照基线（正常创建时为空）。 */
    function snapshotCurrentElements(): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        currentCy.elements().forEach((element) => {
            const data = element.data() as Record<string, unknown> | undefined
            const position = element.isNode() ? (element.position() as NodePosition) : undefined
            syncedElements.set(element.id(), {
                group: element.isNode() ? 'nodes' : 'edges',
                data: data ? { ...data } : {},
                position: position ? { x: position.x, y: position.y } : undefined,
                classes: element.classes().join(' '),
            })
        })
    }

    /**
     * 把映射结果增量写入 Cytoscape：只新增 / 删除 / 更新发生变化的元素。
     *
     * @remarks
     * 全部变更包在一次 batch 内合并样式重算与渲染器通知；
     * 删除先节点后边（删节点会级联删除相连边），新增节点与边一次加入；
     * 同步结束后快照即当前图元素集合。
     * 性能：只 patch 变化元素，避免全量 cy.json 引起的全图样式、包围盒与纹理缓存失效。
     */
    function applyCyElements(cyElements: CyElements): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        const nextIds = new Set<string>()
        const addedNodes: CyElements['nodes'] = []
        const addedEdges: CyElements['edges'] = []
        const removedNodes: string[] = []
        const removedEdges: string[] = []

        currentCy.startBatch()
        try {
            for (const node of cyElements.nodes) {
                nextIds.add(node.data.id)
                const snapshot = syncedElements.get(node.data.id)
                if (!snapshot) {
                    addedNodes.push(node)
                    continue
                }
                syncExistingElement(
                    currentCy.getElementById(node.data.id),
                    node.data,
                    node.position,
                    node.classes,
                    snapshot,
                )
            }

            for (const edge of cyElements.edges) {
                nextIds.add(edge.data.id)
                const snapshot = syncedElements.get(edge.data.id)
                if (!snapshot) {
                    addedEdges.push(edge)
                    continue
                }
                syncExistingElement(
                    currentCy.getElementById(edge.data.id),
                    edge.data,
                    undefined,
                    edge.classes,
                    snapshot,
                )
            }

            for (const [id, snapshot] of syncedElements) {
                if (nextIds.has(id)) {
                    continue
                }
                if (snapshot.group === 'nodes') {
                    removedNodes.push(id)
                } else {
                    removedEdges.push(id)
                }
            }

            for (const id of removedNodes) {
                const element = currentCy.getElementById(id)
                if (element.length > 0) {
                    element.remove()
                }
            }
            for (const id of removedEdges) {
                const element = currentCy.getElementById(id)
                if (element.length > 0) {
                    element.remove()
                }
            }

            if (addedNodes.length > 0 || addedEdges.length > 0) {
                currentCy.add({ nodes: addedNodes, edges: addedEdges })
            }
        } finally {
            currentCy.endBatch()
        }

        for (const node of addedNodes) {
            syncedElements.set(node.data.id, createElementSnapshot('nodes', node.data, node.position, node.classes))
        }
        for (const edge of addedEdges) {
            syncedElements.set(edge.data.id, createElementSnapshot('edges', edge.data, undefined, edge.classes))
        }
        for (const id of removedNodes) {
            syncedElements.delete(id)
        }
        for (const id of removedEdges) {
            syncedElements.delete(id)
        }
    }

    /**
     * 对仍在图中的元素只写变化字段，并就地更新其快照。
     *
     * @remarks
     * 性能：字段无变化时不调用 Cytoscape，避免无意义的样式重算与渲染通知。
     */
    function syncExistingElement(
        element: ReturnType<Core['getElementById']>,
        nextData: object,
        nextPosition: NodePosition | undefined,
        nextClasses: readonly string[] | undefined,
        snapshot: SyncedElementSnapshot,
    ): void {
        if (element.length === 0) {
            return
        }

        if (snapshot.group === 'edges') {
            const endpoints = nextData as { source?: unknown; target?: unknown }
            if (endpoints.source !== snapshot.data.source || endpoints.target !== snapshot.data.target) {
                // 边的端点不经 data 改写，走公开 move
                ;(element as unknown as { move(location: { source?: string; target?: string }): unknown }).move({
                    source: endpoints.source as string,
                    target: endpoints.target as string,
                })
            }
        }

        const dataChanges = diffElementData(snapshot.data, nextData)
        if (dataChanges) {
            element.data(dataChanges)
            snapshot.data = { ...(nextData as Record<string, unknown>) }
        }

        if (nextPosition) {
            if (
                !snapshot.position ||
                snapshot.position.x !== nextPosition.x ||
                snapshot.position.y !== nextPosition.y
            ) {
                element.position(nextPosition)
                snapshot.position = { x: nextPosition.x, y: nextPosition.y }
            }
        } else {
            snapshot.position = undefined
        }

        const nextClassNames = nextClasses?.join(' ') ?? ''
        if (snapshot.classes !== nextClassNames) {
            element.classes(nextClasses ? [...nextClasses] : [])
            snapshot.classes = nextClassNames
        }
    }

    /** 逐字段比较 data：只产出变化键（含被移除键的 undefined），无变化返回 null。 */
    function diffElementData(previous: Record<string, unknown>, next: object): Record<string, unknown> | null {
        const nextRecord = next as Record<string, unknown>
        const changes: Record<string, unknown> = {}
        let changed = false

        for (const [name, value] of Object.entries(nextRecord)) {
            if (Object.is(previous[name], value)) {
                continue
            }
            changes[name] = value
            changed = true
        }
        for (const name of Object.keys(previous)) {
            if (name in nextRecord) {
                continue
            }
            changes[name] = undefined
            changed = true
        }

        return changed ? changes : null
    }

    /** 为新加入的元素建立同步快照。 */
    function createElementSnapshot(
        group: SyncedElementSnapshot['group'],
        data: object,
        position: NodePosition | undefined,
        classes: readonly string[] | undefined,
    ): SyncedElementSnapshot {
        return {
            group,
            data: { ...(data as Record<string, unknown>) },
            position: position ? { x: position.x, y: position.y } : undefined,
            classes: classes?.join(' ') ?? '',
        }
    }

    // ── 私有辅助：样式声明表 ──

    /** 归一化声明集合的属性名并复制成声明表自有的副本（调用方的 Map 不入表）。 */
    function normalizeTargets(
        targets: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
    ): Map<string, Record<string, number | string>> {
        const normalizedTargets = new Map<string, Record<string, number | string>>()
        for (const [id, styles] of targets) {
            const normalized: Record<string, number | string> = {}
            for (const [name, value] of Object.entries(styles)) {
                normalized[normalizeStyleName(name)] = value
            }
            normalizedTargets.set(id, normalized)
        }
        return normalizedTargets
    }

    /** 归一化后的新旧目标记录是否逐属性相等。 */
    function targetRecordsEqual(
        previous: Readonly<Record<string, number | string>> | undefined,
        next: Readonly<Record<string, number | string>>,
    ): boolean {
        if (!previous) {
            return false
        }
        const previousKeys = Object.keys(previous)
        if (previousKeys.length !== Object.keys(next).length) {
            return false
        }
        return previousKeys.every((name) => Object.is(previous[name], next[name]))
    }

    /**
     * 求本次声明真正需要重算有效样式的元素 ID。
     *
     * @remarks
     * 目标记录变化的元素必算；记录不变但 owner 的次序后移、且后续 owner 在同元素上声明了同名属性时，
     * 覆盖关系可能翻转，也须算。
     * 性能：跳过目标未变的元素，避免每帧全量重算与写入样式。
     */
    function collectChangedIds(
        normalized: ReadonlyMap<string, Readonly<Record<string, number | string>>>,
        previousDeclaration: StyleDeclaration | undefined,
    ): Set<string> {
        const changed = new Set<string>()
        for (const [id, styles] of normalized) {
            if (!targetRecordsEqual(previousDeclaration?.targets.get(id), styles)) {
                changed.add(id)
            }
        }
        if (previousDeclaration) {
            for (const id of previousDeclaration.targets.keys()) {
                if (!normalized.has(id)) {
                    changed.add(id)
                }
            }
        }

        if (previousDeclaration) {
            const ownerOrder = previousDeclaration.order
            for (const declaration of styleDeclarations.values()) {
                if (declaration === previousDeclaration || declaration.order <= ownerOrder) {
                    continue
                }
                for (const [id, styles] of declaration.targets) {
                    if (changed.has(id)) {
                        continue
                    }
                    const ownerStyles = normalized.get(id)
                    if (!ownerStyles) {
                        continue
                    }
                    if (Object.keys(styles).some((name) => name in ownerStyles)) {
                        changed.add(id)
                    }
                }
            }
        }

        return changed
    }

    /** 取指定元素当前有效样式的快照；无有效样式的元素不出现在结果中。 */
    function snapshotEffectiveStyles(ids: ReadonlySet<string>): Map<string, Record<string, number | string>> {
        const snapshot = new Map<string, Record<string, number | string>>()
        for (const id of ids) {
            const styles = effectiveStyles.get(id)
            if (styles) {
                snapshot.set(id, styles)
            }
        }
        return snapshot
    }

    /** 按声明顺序重算指定元素的有效样式：后声明的同名属性覆盖前者；无声明时移除该元素条目。 */
    function recomputeEffectiveStyles(ids: ReadonlySet<string>): void {
        const declarations = orderedDeclarations()
        for (const id of ids) {
            let merged: Record<string, number | string> | undefined
            for (const declaration of declarations) {
                const styles = declaration.targets.get(id)
                if (!styles) {
                    continue
                }
                merged = { ...merged, ...styles }
            }
            if (merged) {
                effectiveStyles.set(id, merged)
            } else {
                effectiveStyles.delete(id)
            }
        }
    }

    /** 按 order 升序取全部声明。 */
    function orderedDeclarations(): StyleDeclaration[] {
        return [...styleDeclarations.values()].sort((left, right) => left.order - right.order)
    }

    /** 一次调用替换该 owner 的完整声明；归一化副本由调用方传入，空映射即撤销。 */
    function replaceDeclaration(
        owner: string,
        normalizedTargets: Map<string, Readonly<Record<string, number | string>>>,
    ): void {
        if (normalizedTargets.size === 0) {
            styleDeclarations.delete(owner)
            return
        }

        styleDeclarations.set(owner, { order: ++declarationOrder, targets: normalizedTargets })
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

            const immediate: Record<string, number | string> = {}
            for (const [name, value] of Object.entries(after)) {
                if (before[name] === value) {
                    continue
                }
                stopDeclarationAnimation(id, name)
                if (motion && isInterpolableStyle(propertyTable, name)) {
                    startDeclarationAnimation(id, name, value, motion, element)
                } else {
                    immediate[name] = value
                }
            }
            if (Object.keys(immediate).length > 0) {
                // 性能：合并为一次对象写入，避免逐属性触发样式重算
                element.style(immediate)
            }

            if (next.has(id)) {
                appliedStyleIds.add(id)
            } else {
                appliedStyleIds.delete(id)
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
            complete: () => forgetDeclarationAnimation(id, name, animation),
        })
        animation.play()

        const animations = activeDeclarationAnimations.get(id) ?? new Map<string, cytoscape.AnimationManipulation>()
        animations.set(name, animation)
        activeDeclarationAnimations.set(id, animations)
    }

    /** 补间自然结束时丢弃句柄；句柄已被替换时不处理。 */
    function forgetDeclarationAnimation(id: string, name: string, animation: cytoscape.AnimationManipulation): void {
        const animations = activeDeclarationAnimations.get(id)
        if (animations?.get(name) !== animation) {
            return
        }
        animations.delete(name)
        if (animations.size === 0) {
            activeDeclarationAnimations.delete(id)
        }
    }

    /** 按 Cytoscape 的属性类型判定可插值性：数值与颜色可插值。 */
    function isInterpolableStyle(propertyTable: CyStylePropertyTable, name: string): boolean {
        const property = propertyTable.properties[name]
        const type = property?.type ?? property?.pointsTo?.type
        return Boolean(type && (type.number || type.color))
    }

    /** 统一属性名为 Cytoscape 的连字符形式，保证不同拼写的同名属性可以互相覆盖；结果按原名缓存。 */
    function normalizeStyleName(name: string): string {
        const cached = normalizedStyleNames.get(name)
        if (cached !== undefined) {
            return cached
        }
        const normalized = name.replace(/[A-Z]/g, dashLowercase)
        normalizedStyleNames.set(name, normalized)
        return normalized
    }

    /**
     * 修剪声明表中已不在当前图的元素 ID，并丢弃其缓存的有效样式与写入记录。
     *
     * @remarks
     * 性能：用同步快照判断元素存在，避免逐 ID 调 getElementById。
     */
    function pruneDeclaredStyles(): void {
        const missingIds = new Set<string>()
        for (const [owner, declaration] of styleDeclarations) {
            // targets 是 normalizeTargets 自建的副本，可就地改写
            // 将来若直接把调用方的 Map 放进声明表，这层前提就不成立
            for (const id of declaration.targets.keys()) {
                if (!syncedElements.has(id)) {
                    declaration.targets.delete(id)
                    missingIds.add(id)
                }
            }

            if (declaration.targets.size === 0) {
                styleDeclarations.delete(owner)
            }
        }

        for (const id of missingIds) {
            effectiveStyles.delete(id)
            appliedStyleIds.delete(id)
        }
    }

    /**
     * 图同步后补写声明样式：只写尚未落到元素上的元素，且每元素合并为一次对象写入。
     *
     * @remarks
     * 已写入且仍在当前图的元素，其有效样式已在声明变更时写入，不重复重放；
     * 存活补间的属性跳过写入，让补间自然播到声明终值。
     * 性能：避免每次同步重放全图声明，减少样式重算与渲染器通知。
     */
    function replayDeclaredStyles(): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        pruneDeclarationAnimations()
        for (const [id, styles] of effectiveStyles) {
            if (appliedStyleIds.has(id)) {
                continue
            }
            const element = currentCy.getElementById(id)
            if (element.length === 0) {
                continue
            }
            const pending: Record<string, number | string> = {}
            for (const [name, value] of Object.entries(styles)) {
                if (hasDeclarationAnimation(id, name)) {
                    continue
                }
                pending[name] = value
            }
            if (Object.keys(pending).length > 0) {
                element.style(pending)
            }
            appliedStyleIds.add(id)
        }
    }

    /** 丢弃已不在当前图的元素的声明补间句柄；同 ID 元素原地保留，其动画继续存活。 */
    function pruneDeclarationAnimations(): void {
        const currentCy = cy
        if (!currentCy) {
            return
        }

        for (const [id, animations] of activeDeclarationAnimations) {
            if (currentCy.getElementById(id).length > 0) {
                continue
            }
            for (const animation of animations.values()) {
                animation.stop()
            }
            activeDeclarationAnimations.delete(id)
        }
    }

    /** 该元素该属性当前是否有存活的声明补间。 */
    function hasDeclarationAnimation(id: string, name: string): boolean {
        return activeDeclarationAnimations.get(id)?.has(name) ?? false
    }

    // ── 私有辅助：格点背景 ──

    /** 置格点重画标记；同一帧的多个视口事件在 render 回调合并为一次重画。 */
    function markDotGridDirty(): void {
        gridDirty = true
    }

    /** render 事件回调：按 dirty 重画格点，异常隔离不向渲染循环传播。 */
    function flushDotGrid(): void {
        if (!gridDirty || !gridBackgroundLayer || !cy) {
            return
        }
        gridDirty = false
        try {
            drawDotGrid()
        } catch (error) {
            console.error('[useRenderer] 格点背景刷新异常（已隔离）：', error)
        }
    }

    /**
     * 在 canvas overlay 上绘制离散格点背景。
     *
     * @remarks
     * 格点间距取 DEFAULT_LAYOUT_PARAMETERS.unitDistance。
     * 性能：同一批圆点共用一条路径后统一填充，避免逐点 beginPath/fill 的调用开销。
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

        let pendingDots = 0
        ctx.beginPath()
        for (let x = startX; x <= endX; x += unitDistance) {
            for (let y = startY; y <= endY; y += unitDistance) {
                ctx.moveTo(x + dotRadius, y)
                ctx.arc(x, y, dotRadius, 0, 2 * Math.PI)
                pendingDots++
                if (pendingDots >= DOT_GRID_BATCH_SIZE) {
                    ctx.fill()
                    ctx.beginPath()
                    pendingDots = 0
                }
            }
        }
        if (pendingDots > 0) {
            ctx.fill()
        }
    }

    const api: RendererAPI = {
        mount,
        destroy,
        syncFromGraphData,
        centerOnElement,
        resetView,
        getNodePosition,
        setNodePosition,
        declareStyles,
        attachPopper,
        resolveHit,
        toModelPosition,
        toRenderedPosition,
        onViewportChange,
        getZoom,
        getZoomLimits,
        panBy,
        zoomTo,
    }

    singleton = api
    return api
}

/** 解析容器来源为实际 DOM 元素；ref 取当前值，缺失时返回 null。 */
function resolveRendererContainer(container: RendererContainer | undefined): HTMLElement | null {
    if (!container) {
        return null
    }
    return isRef(container) ? container.value : container
}

/** 属性名中的大写字母转为「连字符 + 小写」，供 normalizeStyleName 替换用。 */
function dashLowercase(char: string): string {
    return `-${char.toLowerCase()}`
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
