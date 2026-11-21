/**
 * 前端页面路由。
 *
 * @remarks
 * 当前 MVP 只有一个主页面：图谱页（Graph.vue，挂在 `/`）。
 */

import { createRouter, createWebHistory } from 'vue-router'
import Graph from '@/views/Graph.vue'

const router = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes: [
        {
            path: '/',
            name: 'graph',
            component: Graph, // 主图谱页面
        },
    ],
})

export default router
