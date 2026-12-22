/**
 * 语义校验统一入口：组装“假想态”、调用引擎语义规则纯函数、命中 error 时统一上报。
 *
 * @remarks
 * 引擎语义族不驻必经入口（判据三段式见 `packages/graph-engine/src/core/rules/invariants/check_invariants.ts`），
 * 义务在调用方。本模块是前端写路径的语义判定收口：
 *
 * 1. 组装：整图级谓词判定的是“给定图”的性质。要判定“假如加上这条边会不会违规”，
 *    须先浅拷贝假想图（`{ ...graph, edges: [...graph.edges, edge] }`）再调用；假想态
 *    组装集中在此，各工具不得各写一份。
 * 2. 上报：命中 error 时写入 `graphStore.lastValidationResult`，
 *    `views/Graph.vue` 的错误面板照常可见；工具另可经自身 notification 就近提示。
 * 3. 落点：住 Runtime 层（`graph/use-case/`）。若搬回 `feature-tools/`，
 *    `useNavigation` / `useLifecycle` 将反向依赖上层，违反层间单向契约。
 *
 * 有意不调用语义规则的写入路径（豁免登记）：
 *
 * 引擎语义族撤出必经入口后，漏调等于静默不校验。审计口径：对语义函数反查引用（IDE“查找引用”），
 * 每个引用点若不在本清单，就应当是 gate。故这里只登记有意不调用者：它给的是代码里查不到的
 * “为什么有意不调”；“谁调用了”不在登记职责内（反查引用即可得，且手写镜像会腐烂）。
 *
 * - `add_node` onCanvasClick 落点：不调 `NODE_COLLISION`；理由：已有 `previewAddNode` 的碰撞拦截（既有例外），confirm 处由 `gateNodeAddition` 兜底。
 * - `preview/` 的预览管线：不调任何语义规则；理由：只读模拟投影、不落库，碰撞探测走 `hasCollisionAt`。
 * - heuristic 端点：不调 `HEURISTIC_NODE_EDGE_TYPE_INVALID`；理由：当前无调用点，前端工具栏只有 real / virtual 四变体，无 heuristic 入口。
 * - 重边 / 自环：不调；理由：二者是引擎恒跑的不变量（非语义族），自环另由 `add_edge` 本地判断。
 * - `fold` 展开分支：不调折叠前提两条；理由：展开无折叠前提，且重跑前提会误伤（前提可随中间编辑失效）。
 * - `operation_controller.ts` 的 `induce`：不调 `NODE_COLLISION` / 环 / 虚节点边类型；理由：只重排既有节点与边（kind 与 direction 原样保留），抽象节点无入边，碰撞在 compose 内重试兜底。
 * - `operation_controller.ts` 的 `internalize`：不调 `NODE_COLLISION`；理由：不新增任何边，节点位置由 compose 散布兜底。
 * - `operation_controller.ts` 的 `diverge`：不调 `NODE_COLLISION` / 启发 / 虚节点边类型；理由：只产“启发引用 + 有向虚边”，形态天然合规；当前图侧启发落点未复检碰撞（该入口尚未接入 UI）。
 * - `cognition/deconstruct.ts`：不调任何语义规则；理由：只改 `childGraphId` + 建空子图 + 子图内沟通节点，不新增任何边。
 * - `add_node` 确认：不调 `EMPTY_LABEL`；理由：与编辑一致允许空节点标签（创建提交前 trim）。
 * - `default_tool.ts`（`update_node` / `update_edge`）：不调 `EMPTY_LABEL`；理由：编辑既有实体不校验空标签，与创建侧放行一致。
 * - `toolbar/delete/delete.ts`：不调任何语义规则；理由：只删，不新增节点与边，而全部语义规则均针对“新增或现存形态”。
 * - `undo` / `redo` 重放：不调任何语义规则；理由：重放已提交批或其精确逆元，形态与首次提交一致，且另走完整 Phase 1 + Phase 3。
 * - `dev/bootstrap.ts` 种子数据：不调任何语义规则；理由：开发期控制台手动调用、非生产写路径，内容固定。
 */

import { useGraphStore } from '@/graph/graph_store'
import {
    validateCollapseDependency,
    validateDuplicateRootTitle,
    validateEmptyTitle,
    validateHeuristicReferences,
    validateNodeCollision,
    validateRealDirectedCycle,
    validateVirtualNodeEdgeType,
} from '@my-project/graph-engine'

import type {
    EdgeData,
    GraphData,
    GraphId,
    GraphRegistry,
    KnowledgeNodeData,
    NodeId,
    NodeRadiusMap,
    ValidationIssue,
} from '@my-project/graph-engine'

/**
 * 语义 gate 判定结果。
 *
 * @remarks
 * `blocked` = issues 中存在 `severity === 'error'` 的项，调用方据此阻断提交。
 */
export interface GateResult {
    /** 命中 error 时为 true，调用方应阻断提交。 */
    blocked: boolean
    /** 首条 error 的 message（供 notification 直接使用）；未阻断时 null。 */
    message: string | null
    /** 命中的全部 issues；未阻断时为空数组。 */
    issues: ValidationIssue[]
}

/**
 * 添加节点的提交前 gate：位置碰撞。
 *
 * @param input - graph 为待写入的图；node 为待添加节点；nodeRadiusOverrides 为半径覆盖表
 * @returns blocked / message；命中时已写入 lastValidationResult
 */
export function gateNodeAddition(input: {
    graph: GraphData
    node: KnowledgeNodeData
    nodeRadiusOverrides?: NodeRadiusMap
}): GateResult {
    const hypotheticalNodes = [...input.graph.nodes, input.node]

    const issues: ValidationIssue[] = input.node.position
        ? validateNodeCollision(input.node.id, input.node.position, hypotheticalNodes, input.nodeRadiusOverrides)
        : []

    return buildGateResult(issues)
}

/**
 * 收集添加边的全部语义问题（纯查询，不写校验状态）。
 *
 * @remarks
 * `gateEdgeAddition` 与悬停预览共用同一组规则；本函数只返回 issues，不触碰 store。
 *
 * @param input - graph 为待判定的图；edge 为待添加边
 * @returns 命中的 issues；无问题时为空数组
 */
export function collectEdgeAdditionIssues(input: { graph: GraphData; edge: EdgeData }): ValidationIssue[] {
    const hypotheticalGraph: GraphData = {
        ...input.graph,
        edges: [...input.graph.edges, input.edge],
    }

    return [
        ...validateRealDirectedCycle(hypotheticalGraph),
        ...validateVirtualNodeEdgeType(hypotheticalGraph),
        ...validateHeuristicReferences(hypotheticalGraph),
    ]
}

/**
 * 添加边的提交前 gate：有向实边环 + 虚节点边类型 + 启发节点引用。
 *
 * @param input - graph 为待写入的图；edge 为待添加边
 * @returns blocked / message；命中时已写入 lastValidationResult
 */
export function gateEdgeAddition(input: { graph: GraphData; edge: EdgeData }): GateResult {
    return buildGateResult(collectEdgeAdditionIssues(input))
}

/**
 * 折叠依赖的提交前 gate：依赖域非空 + 依赖域内无无向边。
 *
 * @param input - graph 为待写入的图；targetNodeId 为折叠目标节点
 * @returns blocked / message；命中时已写入 lastValidationResult
 */
export function gateDependencyCollapse(input: { graph: GraphData; targetNodeId: NodeId }): GateResult {
    return buildGateResult(validateCollapseDependency(input.graph, input.targetNodeId))
}

/**
 * 收集根图标题的语义问题：空标题 + 根图重名。
 *
 * @remarks
 * 纯查询：只调引擎规则，不写校验状态；供 {@link gateRootTitle} 与导入标题冲突判定共用。
 *
 * @param input - registry 为待判定注册表；graphId 为待判定图（重名判定排除自身）；title 为待判定标题
 * @returns 命中的校验问题；无问题时为空数组
 */
export function collectRootTitleIssues(input: {
    registry: GraphRegistry
    graphId: GraphId
    title: string
}): ValidationIssue[] {
    return [
        ...validateEmptyTitle(input.graphId, input.title),
        ...validateDuplicateRootTitle(input.registry, input.graphId, input.title),
    ]
}

/**
 * 根图标题的提交前 gate：空名 + 根图间重名。
 *
 * @param input - registry 为待判定注册表；graphId 为本次标题所属图（重名判定排除自身）；title 为待提交标题
 * @returns blocked / message；命中时已写入 lastValidationResult
 */
export function gateRootTitle(input: { registry: GraphRegistry; graphId: GraphId; title: string }): GateResult {
    return buildGateResult(collectRootTitleIssues(input))
}

/**
 * 根图标题是否为空（引擎判定，供 UI 预检用）。
 *
 * @remarks
 * 只读判定，不产生校验上报；空标题的判定单源在引擎 `validateEmptyTitle`（graphId 不影响空名判定，占位传入）。
 *
 * @param title - 待判定标题原文
 * @returns trim 后为空时为 true
 */
export function hasEmptyRootTitle(title: string): boolean {
    return validateEmptyTitle('', title).length > 0
}

/**
 * 取第一个不与注册表中其他根图重名的标题（重名避让，不阻断创建）。
 *
 * @remarks
 * 供兜底创建使用：创建不得因并存同名根图而失败（否则空白工作区）。preferred 可用时原样返回；
 * 否则依次尝试 `preferred (2)`、`preferred (3)` …。只做重名避让，不产生校验上报。
 *
 * @param input - registry 为待判定注册表；graphId 为本次将要创建的图（重名判定排除自身）；preferred 为首选标题
 * @returns 可用的根图标题
 */
export function findAvailableRootTitle(input: {
    registry: GraphRegistry
    graphId: GraphId
    preferred: string
}): string {
    if (validateDuplicateRootTitle(input.registry, input.graphId, input.preferred).length === 0) {
        return input.preferred
    }

    let suffix = 2
    while (validateDuplicateRootTitle(input.registry, input.graphId, `${input.preferred} (${suffix})`).length > 0) {
        suffix += 1
    }

    return `${input.preferred} (${suffix})`
}

/** 汇总 issues：命中 error 时写入 lastValidationResult，并给出首条错误消息。 */
function buildGateResult(issues: ValidationIssue[]): GateResult {
    const firstError = issues.find((issue) => issue.severity === 'error')

    if (!firstError) {
        return { blocked: false, message: null, issues }
    }

    useGraphStore().lastValidationResult = { valid: false, issues }

    return { blocked: true, message: firstError.message, issues }
}
