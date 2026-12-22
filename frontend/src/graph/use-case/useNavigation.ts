/**
 * 导航卡片用例层模块级单例。
 *
 * @remarks
 * 包含面包屑路径派生、根图定位、根图列表。导航卡片只消费本用例层。
 * computed 求值 / 方法调用时解析 GraphStore 模块级单例（内部 useGraphStore），
 * 懒创建，无前置初始化，后续调用返回同一实例。
 */

import { computed, type ComputedRef } from 'vue'

import type { GraphData, GraphId, ValidationResult } from '@my-project/graph-engine'

import * as graphEngine from '@my-project/graph-engine'

import { useGraphStore } from '@/graph/graph_store'
import { useGraphOperation } from '@/graph/use-case/useGraphOperation'
import { listRootGraphIds, loadGraph, loadLastActiveRootId, clearLastActiveRootId } from '@/persistence'
import { lookupGraph } from '@/graph/utils/graph_registry'
import { reportStorageUnavailable } from '@/graph/utils/data_integrity_reporter'
import { createEmptyRootGraph } from '@/graph/utils/empty_root_graph'

import { gateRootTitle } from './semantic_gate'

/**
 * 根图谱列表项的摘要信息，供导航卡片展示根图谱列表。
 * 只包含列表展示所需的最小字段，不携带 nodes / edges。
 */
export interface RootGraphInfo {
    /** 根图 ID。 */
    id: GraphId

    /** 根图标题。 */
    title: string

    /** 最近更新时间戳（图级，引擎维护）。 */
    updatedAt?: string
}

/**
 * 面包屑路径段视图模型（用例层自持，与组件域 PathSegment 结构一致）。
 */
export interface NavigationSegment {
    /** 图谱 ID。 */
    graphId: GraphId

    /** 图谱标题（缺失时兜底"未命名"）。 */
    title: string

    /** 是否为当前浏览中的图谱。 */
    isCurrent: boolean
}

/**
 * useNavigation 返回的导航用例层单例 API。
 */
export interface NavigationAPI {
    /** 面包屑路径段（从根到叶）。 */
    breadcrumb: ComputedRef<NavigationSegment[]>

    /** 当前根图 ID（路径首段；无图时 null）。 */
    currentRootId: ComputedRef<GraphId | null>

    /** 是否位于根图（路径长度 ≤ 1）。 */
    isAtRoot: ComputedRef<boolean>

    /** 当前图父图 ID（无则 null）。 */
    parentGraphId: ComputedRef<GraphId | null>

    /** 当前图是否存在。 */
    hasCurrentGraph: ComputedRef<boolean>

    /**
     * 切换当前视图到指定图谱，返回是否切换成功（透传 loadGraphToView）。
     *
     * @param graphId - 目标图谱 ID。
     */
    goToGraph(graphId: GraphId): Promise<boolean>

    /**
     * 列出持久化中全部根图谱的摘要，按标题排序（zh-Hans-CN）。
     *
     * @remarks
     * 数据来自持久化全量扫描，不经过 graphRegistry：
     * registry 只持有当前图谱树，无法覆盖全部根图。
     */
    listRootGraphInfos(): Promise<RootGraphInfo[]>

    /**
     * 按 ID 从当前注册表中查找图，供面包屑标题查询等使用。
     *
     * @param graphId - 目标图谱 ID。
     */
    getGraphById(graphId: GraphId): GraphData | undefined

    /**
     * 创建新的空根图并立即持久化，返回新根图 ID。
     *
     * @remarks
     * opts.id 指定固定 GraphId（幂等，已存在则跳过创建）：
     * dev 种子数据（bootstrap）用它保证跨图引用（sourceGraphId）指向稳定 ID；
     * 生产路径（NavigationPanel）不传，走随机 ID。
     * 幂等检查、title gate 与建图批构造均在 commitBatchToGraphs 的准时参数构造器内执行，
     * 基于队列内最新注册表判定：并发同名创建只有一张成功。
     * 提交前经 gateRootTitle 判定空名（EMPTY_TITLE）/ 重名（TITLE_DUPLICATE），命中则
     * 不提交、写 lastValidationResult 并返回 null，调用方据此避免切换到不存在的图。
     *
     * @param title - 根图名称
     * @param opts - [可选] 指定固定 GraphId
     * @returns 新建（或已存在）根图 ID；title gate 命中时 null（不落库）。
     */
    createRootGraph(title: string, opts?: { id?: GraphId }): Promise<GraphId | null>

    /**
     * 重命名根图谱：整图替换并提交 update_graph 图级批（recordLog 默认 true，进操作日志）。
     *
     * @remarks
     * 目标读取、TARGET_NOT_FOUND 防御、title gate 与 update_graph 批构造均在
     * commitBatchToGraphs 的准时参数构造器内执行：基于队列内最新注册表读取 target，
     * 并发修改不会用旧 target 快照覆盖其他字段。
     * 防御：目标不在注册表时构造 TARGET_NOT_FOUND issue 写入 lastValidationResult 并返回失败
     * （不抛异常、不提交）。正常路径构造全量新图 { ...target, title, updatedAt: undefined } 提交；
     * updatedAt 显式剔除由引擎按 executedAt 补写（刷新时间戳）；逆元快照携带旧图
     * （含旧 updatedAt），undo 经 update_graph 逆元恢复历史时刻。
     * 提交前经 gateRootTitle 判定空名（EMPTY_TITLE）/ 重名（TITLE_DUPLICATE），命中则
     * 不提交、写 lastValidationResult 并返回同 issues 的失败结果。
     *
     * @param graphId - 目标根图谱 ID（须在注册表）
     * @param title - 新标题（trim 后入库）
     * @returns 校验结果（valid + issues 汇总），失败时 lastValidationResult 已同步。
     */
    renameRootGraph(graphId: GraphId, title: string): Promise<ValidationResult>

    /**
     * 级联删除根图及其全部子孙子图；若当前视图路径包含 rootId 则静默跳过。
     *
     * @remarks
     * 当前视图是其自身或其后代均拒绝（静默跳过），避免删除当前视图所在子树造成悬空。
     * 视图守卫、引擎 compose `deleteGraphTree` 编排与提交整段在 commitBatchToGraphs 的
     * 准时参数构造器内基于队列内最新 graphPath / graphRegistry 执行：
     * 整棵树在一批事务内删除，任一校验失败整批丢弃（无半删）。
     * `recordLog: false`：根图谱树是操作日志与 undo/redo 的边界，删除不记日志、不可撤销。
     * 仅实际提交成功后，才在此前记录的 lastActiveRootId 指向被删根图时清理它。
     *
     * @param rootId - 要删除的根图 ID，与其全部子孙子图一并删除。
     */
    deleteGraphTree(rootId: GraphId): Promise<void>
}

let singleton: NavigationAPI | null = null

/**
 * 获取导航用例层模块级单例（懒创建）。
 *
 * @remarks
 * computed 求值 / 方法调用时解析 GraphStore 模块级单例（内部 useGraphStore），
 * 懒创建，无前置初始化；后续调用返回同一实例。
 */
export function useNavigation(): NavigationAPI {
    if (!singleton) {
        singleton = createNavigation()
    }
    return singleton
}

function createNavigation(): NavigationAPI {
    const breadcrumb = computed<NavigationSegment[]>(() => {
        const graphStore = useGraphStore()
        return graphStore.graphPath.map((graphId, index) => ({
            graphId,
            title: getGraphById(graphId)?.title ?? '未命名',
            isCurrent: index === graphStore.graphPath.length - 1,
        }))
    })

    const currentRootId = computed<GraphId | null>(() => useGraphStore().graphPath[0] ?? null)
    const isAtRoot = computed<boolean>(() => useGraphStore().graphPath.length <= 1)
    const parentGraphId = computed<GraphId | null>(() => useGraphStore().graphView?.parentGraphId ?? null)
    const hasCurrentGraph = computed<boolean>(() => useGraphStore().graphView !== null)

    async function goToGraph(graphId: GraphId): Promise<boolean> {
        return useGraphStore().loadGraphToView(graphId)
    }

    function getGraphById(graphId: GraphId): GraphData | undefined {
        return lookupGraph(useGraphStore().graphRegistry, graphId)
    }

    async function listRootGraphInfos(): Promise<RootGraphInfo[]> {
        const listed = await listRootGraphIds()
        if (!listed.ok) {
            // 介质不可用：不把空列表冒充"没有根图"，报告后返回空
            reportStorageUnavailable('listRootGraphInfos')
            return []
        }

        const infos: RootGraphInfo[] = []

        for (const graphId of listed.value) {
            const result = await loadGraph(graphId)
            if (!result.ok) continue
            const graph = result.value
            infos.push({
                id: graph.id,
                title: graph.title,
                updatedAt: graph.updatedAt,
            })
        }

        return infos.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
    }

    async function createRootGraph(title: string, opts?: { id?: GraphId }): Promise<GraphId | null> {
        const graphStore = useGraphStore()
        const fixedId = opts?.id
        const id = fixedId ?? graphEngine.generateGraphId()
        let createdId: GraphId | null = null

        await graphStore.commitBatchToGraphs(
            async (context) => {
                // 幂等：指定 ID 且图已存在时直接返回原 ID，不覆盖
                if (fixedId && (await loadGraph(fixedId)).ok) {
                    createdId = id
                    return { kind: 'skip' }
                }

                // 提交前 title gate：空名 / 重名时不提交，写 lastValidationResult、返回 null（消除幽灵 id）
                const gate = gateRootTitle({ registry: context.graphRegistry, graphId: id, title })
                if (gate.blocked) {
                    return { kind: 'reject', validation: { valid: false, issues: gate.issues } }
                }

                const graph = createEmptyRootGraph(id, title)
                createdId = graph.id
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

        return createdId
    }

    async function renameRootGraph(graphId: GraphId, title: string): Promise<ValidationResult> {
        const graphStore = useGraphStore()

        const result = await graphStore.commitBatchToGraphs((context) => {
            const target = lookupGraph(context.graphRegistry, graphId)
            if (!target) {
                return { kind: 'reject', validation: buildTargetNotFoundValidation(graphId) }
            }

            const trimmedTitle = title.trim()

            // 提交前 title gate：空名 / 重名时不提交，写 lastValidationResult，返回同 issues 的失败结果
            const gate = gateRootTitle({ registry: context.graphRegistry, graphId, title: trimmedTitle })
            if (gate.blocked) {
                return { kind: 'reject', validation: { valid: false, issues: gate.issues } }
            }

            // 显式剔除 updatedAt：引擎按“携带值 ?? executedAt”补写（刷新为本次执行时刻）；
            // 逆元快照仍携带旧 updatedAt，undo 时经 update_graph 逆元恢复历史时刻
            const nextGraph: GraphData = { ...target, title: trimmedTitle, updatedAt: undefined }

            // recordLog 默认 true：更名反映用户认知活动，进操作日志（undo / redo 可回溯）
            return {
                kind: 'commit',
                batches: [
                    {
                        kind: 'graphLevel',
                        operations: [{ type: 'update_graph', graph: nextGraph }],
                    },
                ],
            }
        })

        return result.validation
    }

    async function deleteGraphTree(rootId: GraphId): Promise<void> {
        const graphStore = useGraphStore()

        const result = await graphStore.commitBatchToGraphs(
            (context) => {
                // 防御：禁止删除当前视图所在根图（graphPath 含目标即表示当前视图是其自身或后代）
                if (context.graphPath.includes(rootId)) {
                    return { kind: 'skip' }
                }

                // 引擎 compose：注册表驱动枚举整棵树（无 I/O），产出后序 DFS 的清空 / 注销批
                const composed = graphEngine.deleteGraphTree({
                    rootGraphId: rootId,
                    registry: context.graphRegistry,
                })

                // compose 层 error（如目标不在注册表）时写入 lastValidationResult 并阻断，不提交
                if (useGraphOperation().reportComposeValidation(composed.issues, 'graph', rootId)) {
                    return { kind: 'skip' }
                }

                return { kind: 'commit', batches: composed.batches }
            },
            { recordLog: false },
        )

        if (result.outcome === 'committed' && loadLastActiveRootId() === rootId) {
            clearLastActiveRootId()
        }
    }

    return {
        breadcrumb,
        currentRootId,
        isAtRoot,
        parentGraphId,
        hasCurrentGraph,
        goToGraph,
        listRootGraphInfos,
        getGraphById,
        createRootGraph,
        renameRootGraph,
        deleteGraphTree,
    }
}

// ── 私有辅助（校验失败结果） ──

/**
 * 构造目标根图谱不存在的失败校验结果。
 *
 * @param graphId - 缺失的目标根图谱 ID
 * @returns 含 TARGET_NOT_FOUND issue 的失败校验结果
 */
function buildTargetNotFoundValidation(graphId: GraphId): ValidationResult {
    return {
        valid: false,
        issues: [
            {
                severity: 'error',
                code: 'TARGET_NOT_FOUND',
                message: `目标根图谱不存在：${graphId}`,
                targetType: 'graph',
                targetId: graphId,
            },
        ],
    }
}
