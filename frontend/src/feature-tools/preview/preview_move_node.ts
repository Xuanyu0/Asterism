/**
 * 移动预览：回答"把节点移到某处，图会变成什么样，会不会碰撞？"，并提供位移补间。
 *
 * @remarks
 * 服务 move 工具。克隆当前图用 applyBatch 模拟执行，不修改真实图；
 * 补间只负责逐帧产出预览，不触碰渲染层。
 */

import { applyBatch, moveNode } from '@my-project/graph-engine'

import { computeNodeRadiusOverrides } from '@/graph/utils/node_radius'
import { hasErrors } from '@/graph/utils/issue_guard'

import type { GraphData, NodeId, NodePosition } from '@my-project/graph-engine'

/** 节点位移补间的默认时长（ms）：拾取吸附与取消回弹共用。 */
export const NODE_MOVE_GLIDE_DURATION_MS = 100

/**
 * 模拟将 nodeId 节点移动到 desiredPosition，返回预览图与碰撞判定。
 *
 * @remarks
 * move 工具拖动预览的基础：整图切到预览图后，边宽由 mapper 按新位置自动重算
 * （与节点尺寸同源不失步），无需独立边宽逻辑。collides 为 true 时调用方应渲染
 * previewGraph 并施加碰撞高亮（preview-collision class）。moveNode 的 operations 恒生成
 * （碰撞不阻止操作生成），applyBatch 恒 valid，故本函数不需要 valid 字段。
 *
 * @param graph - 操作前的 GraphData 快照。入参不被修改（structuredClone 克隆隔离）
 * @param nodeId - 待移动节点 ID
 * @param desiredPosition - 目标模型坐标
 * @returns previewGraph 与 collides（移动后是否碰撞）。
 */
export function previewMoveNode(
    graph: GraphData,
    nodeId: NodeId,
    desiredPosition: NodePosition,
): { previewGraph: GraphData; collides: boolean } {
    return applyMovePreview(structuredClone(graph), nodeId, desiredPosition)
}

/** 补间的一帧：该帧位置、对应预览图与碰撞判定。 */
export interface NodeMoveGlideFrame {
    position: NodePosition
    previewGraph: GraphData
    collides: boolean
}

/** 位移补间句柄。 */
export interface NodeMoveGlide {
    /** 更换目标点；下一帧起朝新目标插值。 */
    retarget(position: NodePosition): void
    /** 停止补间，此后不再触发任何回调。 */
    cancel(): void
}

/** 位移补间的可选配置（起止点由函数参数给出）。 */
export interface NodeMoveGlideOptions {
    /**
     * 时长（ms）；`<= 0` 表示只在首帧直接落位。
     *
     * @remarks
     * 缺省取 {@link NODE_MOVE_GLIDE_DURATION_MS}；系统要求减少动态效果时取 `0`。
     */
    durationMs?: number
    /** 每帧回调；调用方负责把预览图交给渲染层。 */
    onFrame: (frame: NodeMoveGlideFrame) => void
    /** 到达目标后的回调；`cancel` 时不触发。 */
    onDone?: (frame: NodeMoveGlideFrame) => void
}

/**
 * 把节点位移做成补间：逐帧算插值位置并产出预览图。
 *
 * @remarks
 * 1. 缓动为 ease-out 三次（起手快、收尾缓）；Cytoscape 不做位置动画，位置必须由数据层逐帧给出。
 * 2. 每帧都走 previewMoveNode 的完整管线（克隆 + 引擎操作 + 判定），成本与拖动同量级。
 * 3. 时间基准取首帧时间戳，因此 `durationMs` 从第一次绘制开始计时，不含排帧延迟。
 * 4. 缺省时长由 {@link NODE_MOVE_GLIDE_DURATION_MS} 与"减少动态效果"设置共同决定。
 * 5. 本函数只做模拟与计时，不触碰渲染层；预览图交给 `onFrame` 的调用方处理。
 *
 * @param graph - 操作前的 GraphData 快照，补间期间保持不变
 * @param nodeId - 被移动的节点 ID
 * @param from - 起点（模型坐标）
 * @param to - 初始目标点（模型坐标）
 * @param options - 时长与回调
 * @returns 可重定向目标或取消的句柄
 */
export function glideNodeMove(
    graph: GraphData,
    nodeId: NodeId,
    from: NodePosition,
    to: NodePosition,
    options: NodeMoveGlideOptions,
): NodeMoveGlide {
    const durationMs = options.durationMs ?? defaultGlideDuration()
    let startedAt: number | null = null
    let frameHandle: number | null = null
    let cancelled = false

    // 补间期间只克隆一次：此后每帧在上一帧结果上继续施加移动操作，不再整图深拷贝
    let workingGraph = structuredClone(graph)

    const emit = (position: NodePosition): NodeMoveGlideFrame => {
        const preview = applyMovePreview(workingGraph, nodeId, position)
        workingGraph = preview.previewGraph
        const frame: NodeMoveGlideFrame = { position, ...preview }
        options.onFrame(frame)
        return frame
    }

    const step = (now: number): void => {
        if (cancelled) return

        frameHandle = null
        startedAt ??= now

        const progress = durationMs <= 0 ? 1 : Math.min((now - startedAt) / durationMs, 1)
        const frame = emit(lerpPosition(from, to, easeOutCubic(progress)))

        if (progress < 1) {
            frameHandle = requestAnimationFrame(step)
            return
        }

        options.onDone?.(frame)
    }

    frameHandle = requestAnimationFrame(step)

    return {
        retarget(position: NodePosition): void {
            to = position
        },
        cancel(): void {
            cancelled = true
            if (frameHandle !== null) {
                cancelAnimationFrame(frameHandle)
                frameHandle = null
            }
        },
    }
}

/** 线性插值两点位置。 */
function lerpPosition(from: NodePosition, to: NodePosition, t: number): NodePosition {
    return {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
    }
}

/** ease-out 三次缓动：起手快、收尾缓。 */
function easeOutCubic(progress: number): number {
    return 1 - (1 - progress) ** 3
}

/**
 * 在给定图上施加一次移动并返回新图与碰撞判定。
 *
 * @remarks
 * 与 previewMoveNode 同一条管线（moveNode 产出操作 → applyBatch 施加）；
 * 差别是入参图会被调用方复用，因此本函数不做克隆。
 *
 * @param graph - 可被持续复用的工作图；本函数不修改它
 * @param nodeId - 待移动节点 ID
 * @param desiredPosition - 目标模型坐标
 */
function applyMovePreview(
    graph: GraphData,
    nodeId: NodeId,
    desiredPosition: NodePosition,
): { previewGraph: GraphData; collides: boolean } {
    const result = moveNode({
        nodeId,
        desiredPosition,
        allNodes: graph.nodes,
        nodeRadiusOverrides: computeNodeRadiusOverrides(graph),
    })

    const preview = applyBatch(graph, result.operations, {
        executedAt: new Date().toISOString(),
    })

    return { previewGraph: preview.graph, collides: hasErrors(result.issues) }
}

/** 缺省补间时长：系统要求减少动态效果时退化为单帧落位。 */
function defaultGlideDuration(): number {
    return prefersReducedMotion() ? 0 : NODE_MOVE_GLIDE_DURATION_MS
}

/** 系统是否处于"减少动态效果"设置下。 */
function prefersReducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
}
