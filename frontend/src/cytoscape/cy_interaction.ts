/**
 * 将 Cytoscape 原始事件翻译为项目语义事件。
 * 
 * @remarks
 * 边界：框选不是 Cytoscape 事件，其回调不经本模块。
 */

import type { Core, EventObject } from 'cytoscape'
import type { NodeId, EdgeId } from '@my-project/graph-engine'

/**
 * 功能：
 *
 *     图画布点击位置。
 *
 * 规则：
 *
 *     1. 坐标来自 Cytoscape renderedPosition。
 *     2. 后续是否写入 GraphData 由 operation_controller 决定。
 */
export interface CyCanvasPosition {
    x: number
    y: number
}

/**
 * 功能：
 *
 *     Cytoscape 交互语义事件回调。
 *
 * 规则：
 *
 *     1. 本接口只表达用户行为。
 *     2. 不表达业务操作结果。
 */
export interface CyInteractionHandlers {
    /** 画布空白处单击；`position` 为 Cytoscape 渲染坐标。 */
    onCanvasClicked?: (position: CyCanvasPosition) => void
    /** 节点单击。 */
    onNodeClicked?: (nodeId: NodeId) => void
    /** 边单击。 */
    onEdgeClicked?: (edgeId: EdgeId) => void
    /**
     * 右键点击。
     *
     * @remarks
     * 不区分目标：画布、节点、边上的右键都触发，且不携带命中对象。
     */
    onRightClick?: () => void
    /**
     * 节点双击。
     *
     * @remarks
     * 只有节点上的双击会回调；画布与边上的双击被忽略。
     * `modifiers` 只做透传，本层不据此分支。
     */
    onNodeDoubleClicked?: (nodeId: NodeId, modifiers: { altKey: boolean }) => void
    /** 指针进入节点。 */
    onNodeHovered?: (nodeId: NodeId) => void
    /** 指针离开节点。 */
    onNodeHoverOut?: (nodeId: NodeId) => void
}

/**
 * Cy 事件绑定的句柄。
 *
 * @remarks
 * `destroy` 只解绑本句柄注册的监听，精确到事件名 + 选择器 + handler。
 */
export interface CyEventBinding {
    destroy(): void
}

/**
 * 功能：
 *
 *     绑定 Cytoscape 交互事件。
 *
 * 规则：
 *
 *     1. 只读取 Cytoscape 事件。
 *     2. 只输出项目语义事件。
 *     3. 禁止读取 graph_store。
 *     4. 禁止创建 AtomicOperation。
 *     5. 借用 vue 组合式函数的功能，但非真正的组合式函数
 */
export function bindCyEvents(cy: Core, handlers: CyInteractionHandlers): CyEventBinding {
    function handleTap(event: EventObject): void {
        if (event.target === cy) {
            handlers.onCanvasClicked?.({
                x: event.position.x,
                y: event.position.y,
            })
        } else if (event.target.isNode()) {
            handlers.onNodeClicked?.(event.target.id() as NodeId)
        } else if (event.target.isEdge()) {
            handlers.onEdgeClicked?.(event.target.id() as EdgeId)
        }
    }

    function handleContextTap(): void {
        handlers.onRightClick?.()
    }

    function handleDoubleClick(event: EventObject): void {
        if (event.target.isNode()) {
            handlers.onNodeDoubleClicked?.(event.target.id() as NodeId, readModifiers(event))
        }

        // 画布双击和边双击：不处理（不调用任何 handler）
    }

    function handleNodeMouseOver(event: EventObject): void {
        handlers.onNodeHovered?.(event.target.id() as NodeId)
    }

    function handleNodeMouseOut(event: EventObject): void {
        handlers.onNodeHoverOut?.(event.target.id() as NodeId)
    }

    cy.on('tap', handleTap)
    cy.on('cxttap', handleContextTap)
    cy.on('dblclick', handleDoubleClick)
    cy.on('mouseover', 'node', handleNodeMouseOver)
    cy.on('mouseout', 'node', handleNodeMouseOut)

    return {
        destroy(): void {
            cy.off('tap', handleTap)
            cy.off('cxttap', handleContextTap)
            cy.off('dblclick', handleDoubleClick)
            cy.off('mouseover', 'node', handleNodeMouseOver)
            cy.off('mouseout', 'node', handleNodeMouseOut)
        },
    }
}

/**
 * 从 Cy 原始事件读取本次双击的修饰键。
 *
 * @remarks
 * 双击不派发 pointer 事件，修饰键只能从 `originalEvent` 取；取不到时按未按下处理。
 */
function readModifiers(event: EventObject): { altKey: boolean } {
    const originalEvent = event.originalEvent

    return { altKey: originalEvent instanceof MouseEvent ? originalEvent.altKey : false }
}
