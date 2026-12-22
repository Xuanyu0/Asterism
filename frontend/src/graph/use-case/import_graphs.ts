/**
 * 图数据导入用例层模块级单例：只读预检与信封导入。
 *
 * @remarks
 * 两个公开函数共享同一解析核心（读文件 → JSON.parse → 信封判据 → 结构守卫 → 候选校验）：
 * - inspectImportFile：完全无副作用的只读预检，额外做冲突检测（同 ID 覆盖与根图同名）；
 *   不写持久化 / 图数据 / store 状态，也不产生任何 console 报告（失败仅以返回值表达）。
 * - importGraphTree：把“候选校验 → 写库 → 重注册 → 复核 → 后置条件自检”整段纳入 store
 *   同一串行队列，任一后置条件不成立即返回失败。候选校验失败的响亮报告（写 lastValidationResult
 *   + 开发者通道）只在它的失败路径执行：队列外首次与队列内 TOCTOU 重跑两处都要；
 *   根图标题冲突未获改名授权时写 TITLE_DUPLICATE issues 并拒绝导入，不写库。
 *
 * 文件 I/O（File / file.text）只落在本层，持久化层保持可脱离浏览器测试。
 */

import { validateRegistry } from '@my-project/graph-engine'
import type { GraphData, GraphId, GraphRegistry, ValidationIssue, ValidationResult } from '@my-project/graph-engine'

import { importGraphs, isSupportedExportEnvelope, type WriteFailureReason } from '@/persistence'
import type { GraphExportEnvelope } from '@/persistence'

import { useGraphStore } from '@/graph/graph_store'
import { useSerialQueue } from '@/graph/serial_queue'
import { registerGraph } from '@/graph/utils/graph_registry'
import { DATA_INTEGRITY_PREFIX, reportRegistryInvalid } from '@/graph/utils/data_integrity_reporter'

import { collectRootTitleIssues, findAvailableRootTitle } from './semantic_gate'
import { useLifecycle } from './useLifecycle'

/**
 * 导入失败的成因。
 *
 * @remarks
 * 供 {@link ImportResult} 与 {@link ImportInspection} 共用的具名联合（两结果类型语义不同，非别名）。
 * 取值集合与既有 ImportResult 一致：
 * - unreadable-file：文件读取失败（file.text 报错）
 * - malformed-json：文件内容不是合法 JSON
 * - invalid-envelope：JSON 合法但不符合信封契约（外层判据或载荷元素结构守卫不通过）
 * - invalid-registry：信封内图与库中既有图合并后未通过注册表校验（拒绝导入，库不变）
 * - title-conflict：根图标题与已有或信封内其他根图重名且未获改名授权（拒绝导入，库不变；
 *   TITLE_DUPLICATE issues 写入 lastValidationResult）
 * - storage-failed：介质写入 / 回读失败或队列内残余抛出（细因经 store.storageError 通道呈现）
 */
export type ImportFailureReason =
    | 'unreadable-file'
    | 'malformed-json'
    | 'invalid-envelope'
    | 'invalid-registry'
    | 'title-conflict'
    | 'storage-failed'

/**
 * 图谱信封导入的结果。
 */
export type ImportResult = { ok: true } | { ok: false; reason: ImportFailureReason }

/**
 * 只读预检的结果。
 *
 * @remarks
 * 成功时给出本次导入的两类冲突，无冲突均为 `[]`：
 * - `conflictedTitles`：同 ID 覆盖会影响到的既有根图标题，已去重
 * - `duplicateTitles`：不同 ID 根图同名、导入需自动改名的原始标题，按出现顺序去重
 *   （含信封内不同 ID 根图同名与同 ID 覆盖后撞名）
 * 失败 reason 与 {@link GraphImportAPI.importGraphTree} 同集合同义。
 */
export type ImportInspection =
    | { parsedResult: true; conflictedTitles: string[]; duplicateTitles: string[] }
    | { parsedResult: false; reason: ImportFailureReason }

/**
 * useGraphImport 返回的导入用例层 API。
 */
export interface GraphImportAPI {
    /**
     * 完全无副作用的只读预检：解析 + 判据 + 结构守卫 + 候选校验 + 冲突检测。
     *
     * @remarks
     * 与 {@link GraphImportAPI.importGraphTree} 共享解析核心，故文件层面失败 reason 完全一致。
     * 不写持久化 / 图数据 / store 状态（lastValidationResult / storageError / baseValidationResult 均不动），
     * 也不产生任何 console 报告：校验信息的展示统一后移到确认导入那一刻（见 importGraphTree）。
     * 冲突检测：信封内 id 与内存注册表已存在 id 的交集，逐个映射为其所属根图标题并去重；
     * 另按标题调整辅助纯计算需改名的不同 ID 同名根图原始标题。
     * 预检结果不缓存（用例层不持有状态），只作提示性依据；真正导入时会在串行队列内重跑候选校验。
     *
     * @param file - 用户选择的信封文件
     * @returns 成功 `{ parsedResult: true, conflictedTitles, duplicateTitles }`；失败
     *          `{ parsedResult: false, reason }`（不抛异常）
     */
    inspectImportFile(file: File): Promise<ImportInspection>

    /**
     * 从信封文件导入图数据。
     *
     * @remarks
     * 顺序即契约，校验在写库之前：
     * 1. 读文件文本，失败为 unreadable-file
     * 2. JSON.parse，失败为 malformed-json
     * 3. 信封判据，不符为 invalid-envelope（不写库、不读注册表）
     * 4. 结构守卫：每个载荷元素须为非 null 对象且 id 为非空字符串，且 id 不得重复，不满足为 invalid-envelope
     * 5. 候选校验：内存注册表与信封内图按 id 叠加（信封覆盖同 id）后跑 validateRegistry；
     *    不通过为 invalid-registry，拒绝导入、库不变；由本函数在失败路径写 lastValidationResult
     *    + 响亮报告（队列外首次与队列内 TOCTOU 重跑两处都要）
     * 6. 通过后把"候选校验 → 写库 → 重注册 → 复核 → 后置条件自检"整段纳入 store 同一串行队列：
     *    队列内重跑候选校验，关闭预检与本步之间的 TOCTOU；三条后置条件任一不成立即为 storage-failed；
     *    队列内残余抛出（如既存畸形图令复核遍历抛 TypeError）同样归 storage-failed 并经开发者通道报告，不穿透到调用方
     * 7. 根图标题冲突：不同 ID 同名（含同 ID 覆盖后撞名、信封内互撞）按标题调整辅助计算；
     *    options.renameDuplicateTitles 为 true 时用调整后的信封写入与复核（已有根图不动），
     *    否则写 TITLE_DUPLICATE issues 到 lastValidationResult 并返回 title-conflict、不写库
     *
     * 结构守卫的定位：不是图语义校验（那归 validateRegistry），而是 GraphRegistry 键类型的
     * 前置条件。越过它会污染键空间（graph:undefined / graph:42）并在后续遍历抛未捕获 TypeError。
     *
     * 候选基底用内存注册表而非磁盘：启动已全量注册，且导入只 upsert 不删除，
     * 故内存 ⊇ 磁盘，叠加信封即得写库后的注册表，无需先读盘。
     *
     * 校验前移的理由：否则写库成功而校验失败，baseValidationResult 置位，
     * 应用变只读且不可恢复。
     *
     * 不切图、不刷新导航：成功后的列表刷新由 UI 层负责。
     * 成功后清空操作日志与 redo 栈：当前为全局单日志，临时整体清空。
     *
     * @param file - 用户选择的信封文件
     * @param options - renameDuplicateTitles 为 true 时允许同名根图自动改名后导入；否则冲突返回 title-conflict
     * @returns 导入成功 `{ ok: true }`；失败 `{ ok: false, reason }`（不抛异常）
     */
    importGraphTree(file: File, options?: { renameDuplicateTitles?: boolean }): Promise<ImportResult>
}

let singleton: GraphImportAPI | null = null

/**
 * 获取导入用例层模块级单例（懒创建）。
 */
export function useGraphImport(): GraphImportAPI {
    if (!singleton) {
        singleton = createGraphImport()
    }
    return singleton
}

function createGraphImport(): GraphImportAPI {
    async function inspectImportFile(file: File): Promise<ImportInspection> {
        const parsed = await parseAndValidateEnvelope(file)
        // 失败只以返回值表达：不落 store 状态、不报告（候选校验结果即使随 parsed 上抛也不外泄）
        if (!parsed.ok) return { parsedResult: false, reason: parsed.reason }

        const store = useGraphStore()
        return {
            parsedResult: true,
            conflictedTitles: findConflictingRootTitles(store.graphRegistry, parsed.envelope),
            duplicateTitles: adjustEnvelopeRootTitles(store.graphRegistry, parsed.envelope).duplicateTitles,
        }
    }

    async function importGraphTree(file: File, options?: { renameDuplicateTitles?: boolean }): Promise<ImportResult> {
        const parsed = await parseAndValidateEnvelope(file)
        if (!parsed.ok) {
            reportCandidateInvalidRegistry(parsed)
            return { ok: false, reason: parsed.reason }
        }

        const envelope = parsed.envelope

        return useSerialQueue().runExclusive(async () => {
            try {
                // 队列内重跑校验：parseAndValidateEnvelope 已在队列外校验过一次，此处是 TOCTOU 重跑，不可删
                // 重跑的是 validateEnvelopeSafely（结构守卫 + 候选校验），不只是候选校验
                const revalidation = validateEnvelopeSafely(envelope)
                if (!revalidation.ok) {
                    reportCandidateInvalidRegistry(revalidation)
                    return { ok: false, reason: revalidation.reason }
                }

                const store = useGraphStore()
                const resolved = resolveImportEnvelope(
                    store.graphRegistry,
                    envelope,
                    options?.renameDuplicateTitles === true,
                )
                if (!resolved.ok) {
                    store.lastValidationResult = { valid: false, issues: resolved.issues }
                    return { ok: false, reason: 'title-conflict' }
                }

                // 后置条件 1：写库成功（细因经 storageError 通道呈现）
                const writeResult = await importGraphs(resolved.envelope)
                if (!writeResult.ok) {
                    return reportStorageFailure(writeResult.reason)
                }

                const lifecycle = useLifecycle()
                await lifecycle.registerAllGraphs()

                // 后置条件 2：重注册后信封内每个 id 均以信封内的值存在于注册表
                // 不只验存在性：预存 id 在"写库成功但单图回读失败 / 枚举失败"时留旧值、磁盘是新值，has 为真却分叉
                // 值比较依据：写路径写 JSON.stringify(信封图)、回读是同一字符串的 JSON.parse，键序一致，正常时恒真、故障时恒假
                if (
                    resolved.envelope.graphs.some(
                        (graph) => JSON.stringify(store.graphRegistry.get(graph.id)) !== JSON.stringify(graph),
                    )
                ) {
                    return reportStorageFailure('unknown')
                }

                lifecycle.validateRegistryOnStartup()

                // 后置条件 3：复核通过（彻底关闭"报成功但应用只读"）
                if (store.baseValidationResult !== null) {
                    return reportStorageFailure('unknown')
                }

                // 临时补丁：当前操作日志是全局单份，不区分根图谱；
                // 导入覆盖后清空撤销/重做，防止旧整图逆元快照在后续 undo 时覆盖新数据。
                // 待历史日志与图数据绑定持久化并纳入导入导出后，可改为按受影响根图失效。
                store.operationLog = { entries: [], cursor: -1 }
                store.redoStack = []

                return { ok: true }
            } catch (error) {
                // 队列内残余抛出（如既存畸形图令 validateRegistry 遍历抛 TypeError）不得穿透到调用方
                console.error(`${DATA_INTEGRITY_PREFIX} [IMPORT_QUEUE_THROWN] 导入队列任务抛出未捕获异常：`, error)
                return reportStorageFailure('unknown')
            }
        })
    }

    return { inspectImportFile, importGraphTree }
}

// ── 私有辅助（解析与校验核心） ──

type EnvelopeParseResult =
    | { ok: true; envelope: GraphExportEnvelope }
    | { ok: false; reason: ImportFailureReason; validation?: ValidationResult }

/**
 * 解析信封文件并做候选校验（两个公开函数的共享核心，顺序即契约）。
 *
 * @remarks
 * 顺序：读文件文本 → JSON.parse → 信封判据 → 结构守卫 → 候选校验。
 */
async function parseAndValidateEnvelope(file: File): Promise<EnvelopeParseResult> {
    let text: string
    try {
        text = await file.text()
    } catch {
        return { ok: false, reason: 'unreadable-file' }
    }

    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        return { ok: false, reason: 'malformed-json' }
    }

    if (!isSupportedExportEnvelope(parsed)) {
        return { ok: false, reason: 'invalid-envelope' }
    }

    return validateEnvelopeSafely(parsed)
}

/**
 * 结构守卫 + 候选校验，整体裹 try/catch 兜底。
 *
 * @remarks
 * 载荷元素仅通过键类型前置条件、未必是完整 GraphData；越过守卫的畸形图仍可能在
 * validateRegistry 遍历时抛出（如 nodes 非可迭代）。此处兜住并统一归 invalid-envelope，
 * 兑现"不抛异常"承诺。
 */
function validateEnvelopeSafely(envelope: GraphExportEnvelope): EnvelopeParseResult {
    try {
        if (!envelope.graphs.every(isStructurallyValidEnvelopeElement)) {
            return { ok: false, reason: 'invalid-envelope' }
        }
        if (hasDuplicateGraphIds(envelope.graphs)) {
            return { ok: false, reason: 'invalid-envelope' }
        }
        return validateEnvelopeAgainstRegistry(envelope)
    } catch {
        return { ok: false, reason: 'invalid-envelope' }
    }
}

/**
 * 信封载荷元素的结构守卫：非 null 对象、id 为非空字符串且 title 为字符串。
 *
 * @remarks
 * 只守键类型前置条件（GraphRegistry 键类型与标题读写类型），不是图语义校验（那归 validateRegistry）。
 * title 缺失或非字符串时结构守卫先拒绝，避免标题改名逻辑对非字符串调用 trim 抛错。
 */
function isStructurallyValidEnvelopeElement(element: unknown): boolean {
    if (typeof element !== 'object' || element === null) return false
    const { id, title } = element as { id?: unknown; title?: unknown }
    return typeof id === 'string' && id.length > 0 && typeof title === 'string'
}

/**
 * 结构守卫的 id 唯一性判据：载荷内 id 出现两次即判无效。
 *
 * @remarks
 * 重复 id 是载荷歧义，不是存储故障：写入路径 last-wins（后到者胜），而写库后的
 * 值等价比较会拿先到者比，报 storage-failed，把排查引向存储层。故在守卫处显式拒绝、
 * 归 invalid-envelope。真实导出路径有 visited 去重、产不出重复 id，该判据只对手工 / 篡改文件生效。
 */
function hasDuplicateGraphIds(graphs: GraphExportEnvelope['graphs']): boolean {
    const seen = new Set<string>()
    for (const graph of graphs) {
        if (seen.has(graph.id)) return true
        seen.add(graph.id)
    }
    return false
}

/**
 * 候选校验：内存注册表叠加信封内图（信封覆盖同 id）后跑 validateRegistry。
 *
 * @remarks
 * 完全无副作用：不通过时把校验结果随返回值上抛（invalid-registry + validation），
 * 不写 store、不报告；响亮报告由 {@link reportCandidateInvalidRegistry} 在 importGraphTree 的失败路径执行。
 * 拆出以便 validateEnvelopeSafely 复用；串行队列内重跑的是 validateEnvelopeSafely。
 */
function validateEnvelopeAgainstRegistry(envelope: GraphExportEnvelope): EnvelopeParseResult {
    const store = useGraphStore()
    const candidate = new Map(store.graphRegistry)
    for (const graph of envelope.graphs) registerGraph(candidate, graph)

    const validation = validateRegistry(candidate)
    if (!validation.valid) {
        return { ok: false, reason: 'invalid-registry', validation }
    }

    return { ok: true, envelope }
}

/**
 * 候选校验失败的响亮报告：写 lastValidationResult + 经开发者通道报告。
 *
 * @remarks
 * 只在 importGraphTree 的失败路径调用，两处都要：队列外首次候选校验失败、队列内 TOCTOU 重跑失败。
 * 只读预检 inspectImportFile 走同一共享核心但不调用本辅助，它是完全无副作用的。
 * 非候选校验失败（读文件 / JSON / 信封判据 / 结构守卫）不带 validation，本辅助自然不作声。
 *
 * @param result - 共享核心的失败返回值
 */
function reportCandidateInvalidRegistry(result: EnvelopeParseResult): void {
    if (result.ok || !result.validation) return

    const store = useGraphStore()
    store.lastValidationResult = result.validation
    reportRegistryInvalid(result.validation)
}

// ── 私有辅助（冲突检测） ──

/**
 * 冲突检测：信封内 id 与内存注册表已存在 id 的交集，映射为所属根图标题并去重。
 *
 * @remarks
 * 供只读预检生成同 ID 覆盖提示。映射沿 parentGraphId 向上找根。
 */
function findConflictingRootTitles(registry: GraphRegistry, envelope: GraphExportEnvelope): string[] {
    const titles: string[] = []
    const seen = new Set<string>()

    for (const graph of envelope.graphs) {
        if (!registry.has(graph.id)) continue

        const title = resolveRootTitle(registry, graph.id)
        if (title === undefined || seen.has(title)) continue

        seen.add(title)
        titles.push(title)
    }

    return titles
}

/**
 * 沿 parentGraphId 向上回溯到根，返回根图标题。
 *
 * @remarks
 * 父链断裂时停在断裂处；visited 防御环数据（正常单亲不成环），保证不死循环。
 */
function resolveRootTitle(registry: GraphRegistry, graphId: GraphId): string | undefined {
    let current = registry.get(graphId)
    if (!current) return undefined

    const visited = new Set<GraphId>()
    while (current.parentGraphId) {
        if (visited.has(current.id)) break
        visited.add(current.id)

        const parent = registry.get(current.parentGraphId)
        if (!parent) break
        current = parent
    }

    return current.title
}

// ── 私有辅助（标题冲突与改名方案） ──

/**
 * 计算信封根图标题的改名方案（纯函数，不修改输入与注册表）。
 *
 * @remarks
 * 工作注册表先移除信封内全部图 id（同 ID 覆盖不占旧标题），再按信封顺序逐图写入；
 * 根图经 {@link findAvailableRootTitle} 取可用标题，标题不同则克隆根图改名并记录原始标题
 * （按出现顺序去重）。无改动时原样返回输入信封引用。
 *
 * @param registry - 当前注册表（只读）
 * @param envelope - 待导入信封（只读）
 * @returns 调整后的信封与需要自动改名的根图原始标题列表
 */
function adjustEnvelopeRootTitles(
    registry: GraphRegistry,
    envelope: GraphExportEnvelope,
): { envelope: GraphExportEnvelope; duplicateTitles: string[] } {
    const working = new Map(registry)
    for (const graph of envelope.graphs) working.delete(graph.id)

    const duplicateTitles: string[] = []
    const seenDuplicateTitles = new Set<string>()
    const adjustedGraphs: GraphExportEnvelope['graphs'] = []
    let changed = false

    for (const graph of envelope.graphs) {
        const adjustedGraph = adjustGraphTitle(working, graph, duplicateTitles, seenDuplicateTitles)
        if (adjustedGraph !== graph) changed = true
        working.set(adjustedGraph.id, adjustedGraph)
        adjustedGraphs.push(adjustedGraph)
    }

    return {
        envelope: changed ? { ...envelope, graphs: adjustedGraphs } : envelope,
        duplicateTitles,
    }
}

/**
 * 按工作注册表调整单张图的标题：非根图或标题可用时原样返回；根图标题被占用时追加序号，
 * 并记录原始标题。
 *
 * @param working - 工作注册表（含已处理的前序信封图）
 * @param graph - 当前信封图
 * @param duplicateTitles - 需改名根图的原始标题收集列表
 * @param seenDuplicateTitles - 原始标题去重集合
 * @returns 原图引用或改标题后的克隆图
 */
function adjustGraphTitle(
    working: GraphRegistry,
    graph: GraphData,
    duplicateTitles: string[],
    seenDuplicateTitles: Set<string>,
): GraphData {
    if (graph.kind !== 'root') return graph

    const availableTitle = findAvailableRootTitle({
        registry: working,
        graphId: graph.id,
        preferred: graph.title,
    })
    if (availableTitle === graph.title) return graph

    if (!seenDuplicateTitles.has(graph.title)) {
        seenDuplicateTitles.add(graph.title)
        duplicateTitles.push(graph.title)
    }
    return { ...graph, title: availableTitle }
}

/**
 * 计算导入目标信封：无重名时原样返回；有重名且获改名授权时返回调整后信封，
 * 否则返回拒绝用的 TITLE_DUPLICATE issues（不写 store）。
 *
 * @param registry - 当前注册表（只读）
 * @param envelope - 待导入信封（只读）
 * @param renameDuplicateTitles - 是否允许同名根图自动改名
 * @returns 可用信封或拒绝 issues
 */
function resolveImportEnvelope(
    registry: GraphRegistry,
    envelope: GraphExportEnvelope,
    renameDuplicateTitles: boolean,
): { ok: true; envelope: GraphExportEnvelope } | { ok: false; issues: ValidationIssue[] } {
    const titleAdjustment = adjustEnvelopeRootTitles(registry, envelope)
    if (titleAdjustment.duplicateTitles.length === 0) {
        return { ok: true, envelope }
    }
    if (!renameDuplicateTitles) {
        return { ok: false, issues: collectEnvelopeDuplicateTitleIssues(registry, envelope) }
    }

    // 防御：调整后仍冲突按未授权失败处理（正常路径不可达）
    const remainingIssues = collectEnvelopeDuplicateTitleIssues(registry, titleAdjustment.envelope)
    if (remainingIssues.length > 0) {
        return { ok: false, issues: remainingIssues }
    }
    return { ok: true, envelope: titleAdjustment.envelope }
}

/**
 * 收集信封根图与候选注册表的标题重复问题（纯查询）。
 *
 * @remarks
 * 候选注册表 = 当前注册表叠加信封图（同 ID 覆盖）；逐棵根图经 {@link collectRootTitleIssues}
 * 判定并只保留 TITLE_DUPLICATE（空标题不属标题冲突）。供未授权拒绝与授权后防御复核共用。
 *
 * @param registry - 当前注册表（只读）
 * @param envelope - 待判定信封（只读）
 * @returns 命中的 TITLE_DUPLICATE issues；无冲突为空数组
 */
function collectEnvelopeDuplicateTitleIssues(
    registry: GraphRegistry,
    envelope: GraphExportEnvelope,
): ValidationIssue[] {
    const candidate = new Map(registry)
    for (const graph of envelope.graphs) candidate.set(graph.id, graph)

    const issues: ValidationIssue[] = []
    for (const graph of envelope.graphs) {
        if (graph.kind !== 'root') continue
        for (const issue of collectRootTitleIssues({
            registry: candidate,
            graphId: graph.id,
            title: graph.title,
        })) {
            if (issue.code === 'TITLE_DUPLICATE') issues.push(issue)
        }
    }
    return issues
}

// ── 私有辅助（存储错误通道） ──

/** 导入失败文案（按 WriteResult 的失败成因区分），经既有存储错误通道展示。 */
const STORAGE_FAILURE_MESSAGES: Record<WriteFailureReason, string> = {
    'quota-exceeded': '导入失败：浏览器存储空间不足',
    unavailable: '导入失败：浏览器存储不可用',
    unknown: '导入失败：未知存储错误',
}

/**
 * 存储失败收尾：置存储错误通道并返回 storage-failed。
 *
 * @remarks
 * "返回 storage-failed 当且仅当 storageError 已置位"这一契约收敛在单点，四条失败路径共用：
 * 写库失败、后置条件 2（重注册后值不等价）、后置条件 3（复核未通过）、队列内残余抛出。
 * 写库失败传真实成因；其余三条无法分辨细因，传 'unknown'。
 *
 * @param reason - 存储失败成因
 * @returns 导入失败结果（reason 恒为 storage-failed）
 */
function reportStorageFailure(reason: WriteFailureReason): ImportResult {
    useGraphStore().storageError = {
        reason,
        message: STORAGE_FAILURE_MESSAGES[reason],
    }
    return { ok: false, reason: 'storage-failed' }
}
