/**
 * Cytoscape 渲染样式配置。
 */

/** 画布警示色：删除目标与碰撞冲突共用。 */
export const CANVAS_WARNING_COLOR = '#f87171'

/** 边的默认线色与箭头色。 */
export const CANVAS_EDGE_BASE_COLOR = '#ccc'

/** 删除高亮的节点描边宽度。 */
export const CANVAS_DELETE_OUTLINE_WIDTH = 4

/** 节点描边的默认间隙。 */
export const CANVAS_NODE_OUTLINE_OFFSET = 4

/** 实验：起点候选描边的间隙。 */
export const CANVAS_SOURCE_HOVER_OUTLINE_OFFSET = 16

/** 节点标签的默认透明度与聚焦透明度。 */
export const CANVAS_NODE_TEXT_OPACITY = 0.6
export const CANVAS_NODE_FOCUS_TEXT_OPACITY = 1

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
                'background-color': `#f5f5f4`,
                'border-color': '#78716c',
                'border-width': 2,
                label: 'data(label)',
                'text-valign': 'center' as const,
                'text-halign': 'center' as const,
                color: '#374151',
                'text-opacity': CANVAS_NODE_TEXT_OPACITY,
                'text-outline-color': '#f5f5f4',
                'text-outline-width': 2,
                // 标签硬换行：Cytoscape 只在 text-wrap=wrap 时按 \n 分行；
                // text-max-width 暂设极大值，本轮只让 \n 生效，不引入软折行
                'text-wrap': 'wrap' as const,
                'text-max-width': '9999px',
                // 过渡只覆盖元素不透明度；尺寸、描边与标签透明度由工具声明显式动画
                'transition-property': 'opacity',
                'transition-duration': 90,
            },
        },
        {
            selector: 'node.label-focus',
            style: {
                'text-opacity': CANVAS_NODE_FOCUS_TEXT_OPACITY,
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
                // 边标签：与节点同源 data(label)；白底半透明保证跨线可读
                label: 'data(label)',
                'font-size': 16,
                'line-height': 1.3,
                // 与节点同一字体
                'font-family': '"Source Han Sans SC VF", "Noto Sans SC", monospace',
                color: '#6b7280',
                'text-background-color': '#ffffff',
                'text-background-opacity': 0.75,
                'text-background-padding': '2px',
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
        // 删除目标高亮：节点保留原边框，描边在固定间隙外由 0 长到 4px；边换线色与箭头色
        {
            selector: 'node.delete-target',
            style: {
                'outline-color': CANVAS_WARNING_COLOR,
                'outline-width': CANVAS_DELETE_OUTLINE_WIDTH,
                'outline-style': 'solid',
                'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
            },
        },
        {
            selector: 'edge.delete-target',
            style: {
                'line-color': CANVAS_WARNING_COLOR,
                'target-arrow-color': CANVAS_WARNING_COLOR,
            },
        },
        // 边添加起点高亮：已选起点，蓝色描边 + 默认间隙
        {
            selector: 'node.edge-source-target',
            style: {
                'outline-color': '#3b82f6',
                'outline-width': 4,
                'outline-style': 'solid',
                'outline-offset': CANVAS_NODE_OUTLINE_OFFSET,
            },
        },
        // 实验：起点候选的持久悬停样式，间隙 50
        {
            selector: 'node.edge-source-hover',
            style: {
                'outline-color': '#3b82f6',
                'outline-width': 4,
                'outline-style': 'solid',
                'outline-offset': CANVAS_SOURCE_HOVER_OUTLINE_OFFSET,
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
        // 预览层：碰撞冲突高亮（add-edge / move 等工具复用）
        {
            selector: '.preview-collision',
            style: {
                'border-color': CANVAS_WARNING_COLOR,
            },
        },
        // 添加节点工具：光标跟随占位节点（半透明表示"预览中"；
        // 碰撞时叠加 preview-collision 红框）
        // events: 'no' 让预览节点不参与命中，指针下方的命中不会被占位节点污染，
        // 否则跟随光标的预览节点会挡住空白单击。
        {
            selector: '.add-node-preview',
            style: {
                opacity: 0.5,
                events: 'no' as const,
            },
        },
        // 加边预览：生长端点完全透明，只给预览边提供端点裁剪与箭头落点
        {
            selector: '.edge-preview-end',
            style: {
                opacity: 0,
                events: 'no' as const,
            },
        },
        // 移动工具：已拾取节点半透明（“拾取”不是“多选选中”，不与 multi-selected 共用视觉）
        // 值对齐拖拽中的导航卡片：0.6，过渡 150ms（见节点基础样式的 transition-*）
        {
            selector: '.move-picked',
            style: {
                opacity: 0.6,
            },
        },
        // 搜索定位提示（centerOnElement 施加，1.2s 后移除）
        {
            selector: 'node.search-focus',
            style: {
                'overlay-color': '#3b82f6',
                'overlay-opacity': 0.25,
                'overlay-padding': 10,
            },
        },
        {
            selector: 'edge.search-focus',
            style: {
                'line-color': '#3b82f6',
                width: 4,
                'target-arrow-color': '#3b82f6',
            },
        },
        /**
         * 多选态。不用 Cy 原生 `:selected`：原生选中是 Cy 内部状态，整图重建时会随 elements 一并抹掉。
         */
        {
            selector: 'node.multi-selected',
            style: {
                'outline-color': '#10b981',
                'outline-width': 3,
                'outline-style': 'solid',
                'outline-offset': 0,
            },
        },
        {
            selector: 'edge.multi-selected',
            style: {
                'line-color': '#10b981',
                width: 4,
                'target-arrow-color': '#10b981',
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
