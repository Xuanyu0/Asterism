/**
 * navigation-card/ 子组件树共享的类型定义。
 *
 * @remarks
 * 1. 只放多个组件共用的类型；单组件内部使用的类型留在各自组件内。
 * 2. 纯类型定义，不引用 graphStore 或任何运行时模块。
 */

import type { GraphId } from '@my-project/graph-engine'

export type PanelKind = 'none' | 'navigation' | 'search'

export interface PathSegment {
    graphId: GraphId
    title: string
    isCurrent: boolean
}

/** 搜索结果视图模型。kind 用于左侧类型标识与右侧标签。 */
export interface SearchResult {
    id: string
    kind: 'node' | 'edge'
    label: string
}
