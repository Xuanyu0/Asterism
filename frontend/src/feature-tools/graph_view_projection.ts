/**
 * 图数据变化接线：把当前图与之后的引用替换投影到画布。
 *
 * @remarks
 * 每次投影先声明尺寸过渡，再经渲染层 syncFromGraphData 注入；图数据为空时静默。
 * 附加与释放幂等：重复附加不叠加订阅，释放后不再响应替换。
 */

import { watch } from 'vue'

import { useGraphStore } from '@/graph/graph_store'
import { useRenderer } from '@/cytoscape/useRenderer'
import { declareGraphSizeTransition } from '@/feature-tools/capabilities/visual-effect/declare_styles'

import type { GraphData } from '@my-project/graph-engine'
import type { WatchStopHandle } from 'vue'

/** 尺寸过渡的声明 owner。 */
const GRAPH_SIZE_OWNER = 'graph-size'

/** 当前订阅的停止句柄；null 表示尚未附加。 */
let stopWatch: WatchStopHandle | null = null

/**
 * 附加图数据投影：立即投影当前图，并订阅之后的引用替换。
 *
 * @remarks
 * 已附加时直接返回，不重复订阅也不重复首次投影。
 */
export function attachGraphViewProjection(): void {
    if (stopWatch !== null) {
        return
    }

    const graphStore = useGraphStore()
    const renderer = useRenderer()

    const project = (graphView: GraphData | null): void => {
        if (!graphView) {
            return
        }
        declareGraphSizeTransition(GRAPH_SIZE_OWNER, graphView)
        renderer.syncFromGraphData(graphView)
    }

    project(graphStore.graphView)

    stopWatch = watch(() => graphStore.graphView, project)
}

/** 释放图数据投影：停止订阅。 */
export function releaseGraphViewProjection(): void {
    stopWatch?.()
    stopWatch = null
}
