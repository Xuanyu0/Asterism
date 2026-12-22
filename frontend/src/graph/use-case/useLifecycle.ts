/**
 * 生命周期管理用例层：全量注册、启动全量校验、上次视图恢复与兜底创建（模块级单例）。
 *
 * @remarks
 * 与 useNavigation / useGraphOperation 形态一致（懒创建 + 公开 interface）。
 * 消费方：Graph.vue 启动引导（registerAllGraphs → validateRegistryOnStartup → ensureWorkspaceRoot → loadGraphToView）。
 * 创建兜底根图走 store.commitBatchToGraphs 统一管道，保证创建路径与用户操作路径一致。
 */

import type { GraphId } from '@my-project/graph-engine'
import type { GraphStoreAPI } from '@/graph/graph_store'

import { generateGraphId, validateRegistry } from '@my-project/graph-engine'

import { useGraphStore } from '@/graph/graph_store'
import { createRegistry, lookupGraph, registerGraph } from '@/graph/utils/graph_registry'
import { loadGraph, listGraphIds, loadLastActiveRootId, clearLastActiveRootId } from '@/persistence'
import {
    DATA_INTEGRITY_PREFIX,
    reportCorruptedGraph,
    reportRegistryInvalid,
    reportStorageUnavailable,
} from '@/graph/utils/data_integrity_reporter'
import { createEmptyRootGraph } from '@/graph/utils/empty_root_graph'

import { findAvailableRootTitle } from './semantic_gate'

/**
 * useLifecycle 返回的生命周期用例单例 API。
 */
export interface LifecycleAPI {
    /**
     * 全量注册所有持久化图到注册表。
     *
     * @remarks
     * 启动时遍历全部持久化图逐图加载注册（不按图谱树过滤），
     * 使注册表覆盖全部图，保证跨图查询（makeLookup）与任意图导航都能命中。
     * 注册结果写入全新注册表并一次性替换 store.graphRegistry 引用，使 graphView / 面包屑 / 投影响应；
     * 替换完成后递增 graphRegistryRevision，供装配层识别外部注册表替换。
     * 只做注册，恢复上次视图由 {@link restoreLastActiveRootId} 负责。
     */
    registerAllGraphs(): Promise<void>

    /**
     * 对全注册表跑一次引擎注册表体检（乐观模型 base case）。
     *
     * @remarks
     * 启动时在 registerAllGraphs 之后、任何写入之前调用。合法时 baseValidationResult 置 null
     * （正常路径静默）；违规时 baseValidationResult / lastValidationResult 同步为该结果并响亮报告，
     * 不降级运行。
     *
     * 导入用例在重注册后也调用本函数作防御性复核：启动与导入后同属"以当前全注册表重算基线"，
     * 故复用同一入口，不另设复核函数。
     */
    validateRegistryOnStartup(): void

    /**
     * 恢复上次视图根图 ID。
     *
     * @remarks
     * 读取 lastActiveRootId 并验证其指向健康根图（kind === 'root' 且在注册表）。
     * 异常路径清理 lastActiveRootId 并返回 null：
     * 1. kind 非 root：开发者通道报告（LAST_ACTIVE_NOT_ROOT）
     * 2. 不在注册表：corrupted（registerAllGraphs 已报告）或 missing（已删），静默
     * 3. 无历史（loadLastActiveRootId 为空）：返回 null，不清理
     *
     * 调用前提：registerAllGraphs 已执行（注册表覆盖全部图）。
     *
     * @returns 上次视图根图 ID；无健康根图时 null。
     */
    restoreLastActiveRootId(): GraphId | null

    /**
     * 确保工作区存在一个可用的根图：优先恢复上次视图根图，否则创建兜底根图。
     *
     * @remarks
     * 无副作用（不做注册）：注册由 registerAllGraphs 负责，本函数只恢复或创建。
     * 标题优先取"新图谱"，重名时经 findAvailableRootTitle 避让（追加序号），不阻断创建：
     * 并存同名根图不得使兜底创建失败（否则落空为空白工作区）。
     * 标题避让与建图批构造在 commitBatchToGraphs 的准时参数构造器内基于最新注册表执行，
     * 并发建图时同样避让重名。
     *
     * @returns 可用的根图 ID（恢复的或新建的）。
     */
    ensureWorkspaceRoot(): Promise<GraphId>
}

let singleton: LifecycleAPI | null = null

/**
 * 获取生命周期用例层模块级单例（懒创建）。
 *
 * @remarks
 * 方法调用时解析 GraphStore 模块级单例（内部 useGraphStore），懒创建，无前置初始化。
 */
export function useLifecycle(): LifecycleAPI {
    if (!singleton) {
        singleton = createLifecycle()
    }
    return singleton
}

function createLifecycle(): LifecycleAPI {
    async function registerAllGraphs(): Promise<void> {
        const store = useGraphStore()

        const listed = await listGraphIds()
        if (!listed.ok) {
            // 介质枚举失败：不把“读不到”当作“没有图”（否则用户会以为数据丢失）
            reportStorageUnavailable('registerAllGraphs')
            return
        }

        // 旁侧构建全新注册表：保留既有内存图，再由磁盘读数覆盖/补充，最后一次性替换引用
        // （原地 Map.set 不会触发 shallowReactive）
        const registry = createRegistry()
        for (const graph of store.graphRegistry.values()) {
            registerGraph(registry, graph)
        }
        for (const graphId of listed.value) {
            const result = await loadGraph(graphId)
            if (!result.ok) {
                if (result.reason === 'corrupted') {
                    reportCorruptedGraph(graphId, '已跳过加载')
                }
                continue
            }
            registerGraph(registry, result.value)
        }

        store.graphRegistry = registry
        rebuildCurrentGraphPath(store)
        store.graphRegistryRevision += 1
    }

    function validateRegistryOnStartup(): void {
        const store = useGraphStore()
        const result = validateRegistry(store.graphRegistry)

        if (result.valid) {
            // base case 成立：不产任何输出（正常路径静默）
            store.baseValidationResult = null
            return
        }

        // base case 不成立：置状态（守卫据此阻断写入）并响亮报告
        store.baseValidationResult = result
        store.lastValidationResult = result
        reportRegistryInvalid(result)
    }

    function restoreLastActiveRootId(): GraphId | null {
        const registry = useGraphStore().graphRegistry
        const lastRootId = loadLastActiveRootId()
        if (!lastRootId) return null

        const lastRootGraph = registry.get(lastRootId)
        if (!lastRootGraph) {
            // 不在注册表：corrupted（registerAllGraphs 已报告）或 missing（已删），清理并返回 null
            clearLastActiveRootId()
            return null
        }
        if (lastRootGraph.kind !== 'root') {
            reportNonRootLastActive(lastRootId)
            clearLastActiveRootId()
            return null
        }
        return lastRootId
    }

    async function ensureWorkspaceRoot(): Promise<GraphId> {
        const restoredRootId = restoreLastActiveRootId()
        if (restoredRootId) return restoredRootId

        const store = useGraphStore()
        const graphId = generateGraphId()

        await store.commitBatchToGraphs(
            (context) => {
                // 重名避让（非阻断）：基于队列内最新注册表，并存同名根图不得使兜底创建失败
                const title = findAvailableRootTitle({
                    registry: context.graphRegistry,
                    graphId,
                    preferred: '新图谱',
                })

                // 无健康根图：创建兜底根图
                const graph = createEmptyRootGraph(graphId, title)
                return {
                    kind: 'commit',
                    batches: [
                        {
                            kind: 'graphLevel',
                            operations: [{ type: 'add_graph', graph }],
                        },
                    ],
                }
            },
            { recordLog: false },
        )

        return graphId
    }

    return {
        registerAllGraphs,
        validateRegistryOnStartup,
        restoreLastActiveRootId,
        ensureWorkspaceRoot,
    }
}

// ── 私有辅助（当前路径重建） ──

/**
 * 按当前注册表重建当前视图的 graphPath（替换注册表引用后调用）。
 *
 * @remarks
 * 从当前图沿 parentGraphId 回溯到根；visited 防御环数据，父链断裂处停止。
 * 路径未变化时不写入，避免无谓触发。
 */
function rebuildCurrentGraphPath(store: GraphStoreAPI): void {
    const current = store.graphView
    if (!current) return

    const path: GraphId[] = [current.id]
    const visited = new Set<GraphId>([current.id])
    let cursor = current
    while (cursor.parentGraphId) {
        const parentId = cursor.parentGraphId
        if (visited.has(parentId)) break

        const parent = lookupGraph(store.graphRegistry, parentId)
        if (!parent) break

        visited.add(parentId)
        path.unshift(parentId)
        cursor = parent
    }

    const unchanged = path.length === store.graphPath.length && path.every((id, index) => id === store.graphPath[index])
    if (!unchanged) {
        store.graphPath = path
    }
}

// ── 私有辅助（开发者通道报告） ──

/**
 * lastActiveRootId 指向非根图报告（开发者通道）。restoreLastActiveRootId 恢复上次视图时发现
 * lastActiveRootId 对应图 kind !== 'root'（数据异常）时调用。
 *
 * @param graphId - 非根图的 ID
 */
function reportNonRootLastActive(graphId: GraphId): void {
    console.warn(
        `${DATA_INTEGRITY_PREFIX} [LAST_ACTIVE_NOT_ROOT] lastActiveRootId 指向非根图 "${graphId}"，已清理并跳过恢复`,
    )
}
