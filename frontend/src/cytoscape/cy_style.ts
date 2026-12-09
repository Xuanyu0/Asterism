/**
 * Cytoscape 渲染样式配置。
 */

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
                // 与浮空窗输入框同源：拉丁 Consolas、汉字 Noto Sans SC
                // 值受 Cytoscape 的 fontFamily 正则限制：族名只能用双引号
                'font-family': 'Consolas, "Noto Sans SC", "Microsoft YaHei", monospace',
                'background-color': `#f5f5f4`,
                'border-color': '#78716c',
                'border-width': 2,
                label: 'data(label)',
                'text-valign': 'center' as const,
                'text-halign': 'center' as const,
                color: '#374151',
                'text-opacity': 0.6,
                'text-outline-color': '#f5f5f4',
                'text-outline-width': 2,
                // 标签硬换行：Cytoscape 只在 text-wrap=wrap 时按 \n 分行；
                // text-max-width 暂设极大值，本轮只让 \n 生效，不引入软折行
                'text-wrap': 'wrap' as const,
                'text-max-width': '9999px',
                // 过渡同时覆盖标签透明度与元素不透明度；Cytoscape 无缓动函数，一律线性
                'transition-property': 'text-opacity, opacity',
                'transition-duration': 150,
            },
        },
        {
            selector: 'node.label-focus',
            style: {
                'text-opacity': 1,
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
                'line-color': '#ccc',
                'curve-style': 'bezier',
                'arrow-scale': 1.4,
                // 边标签：与节点同源 data(label)；白底半透明保证跨线可读
                label: 'data(label)',
                'font-size': 16,
                'line-height': 1.3,
                // 与节点、浮空窗输入框同源
                'font-family': 'Consolas, "Noto Sans SC", "Microsoft YaHei", monospace',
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
                'target-arrow-color': '#ccc',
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
        // 删除目标高亮
        {
            selector: '.delete-target',
            style: {
                'border-width': 3,
                'border-color': '#ef4444',
                'border-style': 'solid',
            },
        },
        {
            selector: 'edge.delete-target',
            style: {
                'line-color': '#ef4444',
                width: 4,
                'target-arrow-color': '#ef4444',
            },
        },
        // 边添加起点高亮
        {
            selector: '.edge-source-target',
            style: {
                'border-width': 3,
                'border-color': '#3b82f6',
                'border-style': 'solid',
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
                'border-color': '#ef4444',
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
