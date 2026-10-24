/**
 * 框选手势的纯几何：矩形归一化、容器边界 clamp、包围盒与矩形相交判定。
 *
 * @remarks
 * 全部为纯函数：无状态、不读写 DOM、不依赖 Cytoscape 的值，故可脱离 Cy 单测。
 *
 * 约定：
 * 1. 坐标一律是容器局部 css px；调用方负责把 client 坐标减去容器左上角再传入。
 * 2. 相交判定为闭区间——仅边或角接触也算相交。
 * 3. {@link BoundingBox} 的字段与 Cytoscape `renderedBoundingBox()` 输出一致，可直接传入。
 */

/** 单个坐标点，容器局部 css px。 */
export interface RectPoint {
    x: number
    y: number
}

/** 归一化后的矩形（左上 / 右下），容器局部 css px。 */
export interface BoxRect {
    left: number
    top: number
    right: number
    bottom: number
}

/** 元素包围盒，形状与 Cytoscape 的包围盒输出一致。 */
export interface BoundingBox {
    x1: number
    y1: number
    x2: number
    y2: number
}

/**
 * 把值夹到 `[0, max]` 内。
 *
 * @param max - 上界；调用方传容器在该轴上的长度
 */
export function clampToRange(value: number, max: number): number {
    return Math.min(Math.max(value, 0), max)
}

/**
 * 由起点与终点得到左上 / 右下规范化的矩形，两个点的先后方向任意。
 */
export function normalizeBoxRect(start: RectPoint, end: RectPoint): BoxRect {
    return {
        left: Math.min(start.x, end.x),
        top: Math.min(start.y, end.y),
        right: Math.max(start.x, end.x),
        bottom: Math.max(start.y, end.y),
    }
}

/**
 * 判断元素包围盒与矩形是否相交（闭区间，角接触即相交）。
 */
export function boundingBoxIntersectsRect(box: BoundingBox, rect: BoxRect): boolean {
    return box.x1 <= rect.right && box.x2 >= rect.left && box.y1 <= rect.bottom && box.y2 >= rect.top
}
