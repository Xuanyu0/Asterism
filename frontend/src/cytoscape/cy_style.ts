/**
 * Cytoscape 渲染样式配置：只放基础外观。
 */

/** 边的默认线色与箭头色。 */
export const CANVAS_EDGE_BASE_COLOR = '#ccc'

/** 节点标签的默认透明度。 */
export const CANVAS_NODE_TEXT_OPACITY = 0.75

/**
 * 创建 Cytoscape 样式配置。
 */
export function createCytoscapeStyle() {
    return [
        // 节点基础
        {
            selector: 'node',
            style: {
                width: 'data(nodeDiameter)',
                height: 'data(nodeDiameter)',
                'font-size': 'data(fontSize)',
                'line-height': 1.5,
                // 字体：项目自带的思源黑体（Source Han Sans SC VF），中英文同一字形
                // 值受 Cytoscape 的 fontFamily 正则限制：族名只能用双引号
                'font-family': '"Source Han Sans SC VF", "Noto Sans SC", monospace',
                'font-weight': 400,
                'background-color': `#f5f5f4`,
                'border-color': '#78716c',
                'border-width': 2,
                label: 'data(label)',
                'text-valign': 'center' as const,
                'text-halign': 'center' as const,
                // 节点在不透明时标签为 gray-800
                // 一个有趣的发现：头部不动而仅转眼球时，同一灰色平视看起来比斜视更深
                color: '#1e2939',
                'text-opacity': CANVAS_NODE_TEXT_OPACITY,
                'text-outline-color': '#f5f5f4',
                'text-outline-width': 2,
                // 标签硬换行：Cytoscape 只在 text-wrap=wrap 时按 \n 分行；
                // text-max-width 暂设极大值，本轮只让 \n 生效，不引入软折行
                'text-wrap': 'wrap' as const,
                'text-max-width': '9999px',
            },
        },
        {
            selector: 'node.node-real',
            style: {
                'border-style': 'solid',
            },
        },
        {
            selector: 'node.node-virtual',
            style: {
                'border-style': 'dashed',
                'border-color': '#fb923c',
                'background-color': '#fff7ed',
                color: '#7c2d12',
                'text-outline-color': '#fff7ed',
            },
        },
        // 边基础
        {
            selector: 'edge',
            style: {
                width: 'data(edgeWidth)',
                'line-color': CANVAS_EDGE_BASE_COLOR,
                'curve-style': 'bezier',
                'arrow-scale': 1.4,
                // 边标签：与节点同源 data(label)；白色描边保证跨线可读
                label: 'data(label)',
                'font-size': 16,
                'line-height': 1.3,
                // 与节点同一字体
                'font-family': '"Source Han Sans SC VF", "Noto Sans SC", monospace',
                color: '#4a5565',
                'text-outline-color': '#ffffff',
                'text-outline-width': 1,
                // 与节点同源：硬换行需要 text-wrap=wrap，软折行阈值暂设极大值
                'text-wrap': 'wrap' as const,
                'text-max-width': '9999px',
            },
        },
        {
            selector: 'edge.edge-real',
            style: {
                'line-style': 'solid',
            },
        },
        {
            selector: 'edge.edge-virtual',
            style: {
                'line-style': 'dashed',
            },
        },
        {
            selector: 'edge.edge-directed',
            style: {
                'target-arrow-color': CANVAS_EDGE_BASE_COLOR,
                'target-arrow-shape': 'triangle',
            },
        },
        {
            selector: 'edge.edge-undirected',
            style: {
                'target-arrow-shape': 'none',
            },
        },
        // 沟通节点
        {
            selector: 'node.ref-communication',
            style: {
                opacity: 0.5,
            },
        },
        // 折叠依赖指示
        {
            selector: '.has-folded-deps',
            style: {
                'border-width': 4,
                'border-color': '#9333ea',
                'border-style': 'double',
            },
        },
        /**
         * 压掉 Cy 内置的按下态覆盖层：它在库自带样式表里，用户 style 只能靠追加覆盖。
         * `autoungrabify` / `autounselectify` 都抑制不了这层，按下节点或边时会闪一层黑色 overlay。
         */
        {
            selector: ':active',
            style: {
                'overlay-opacity': 0,
            },
        },
    ]
}
