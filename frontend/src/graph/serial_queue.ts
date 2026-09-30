/**
 * 通用 in-flight 串行处理队列：异步任务按到达顺序逐个执行，同一时刻至多一个任务在飞行。
 *
 * @remarks
 * 通用并发机制，不依赖 GraphData / store / 渲染层，任何需要「同任务内原子」语义的调用方皆可复用。
 * 当前负载是 Runtime 状态与图业务层的四个写入口（loadGraphToView / commitBatchToGraphs / undo / redo）：
 * 这四者内部都是「读 registry → 算新值 → 写回」，被 await 切成两段后并发交错会丢更新；入队即恢复
 * 异步化前同步临界区的同任务内原子语义。
 *
 * 形态：模块级单例。队列状态收在 {@link createSerialQueue} 闭包内，
 * 模块级 singleton 懒创建、经 {@link useSerialQueue} 取用；
 * 测试经 {@link resetSerialQueueForTests} 复位。
 *
 * 为什么不是 Promise 链（p.then(...)）：
 * 1. 可读性——串行语义显式落在「数组 + 出队循环」上，而不是藏在链式 then 的闭包里；
 * 2. finally 复位显式——isDraining 的复位写在同一段出队逻辑的 finally，异常路径一目了然。
 */

// reset 的逃生口：指向「当前在飞队列」的清空能力，使 reset 能真正清掉待执行任务。
// 刻意不暴露复位 isDraining——旧闭包已被丢弃，强行标记空闲反而会被误认为可复用。
let clearActiveQueue: (() => void) | null = null

/**
 * 丢弃当前串行队列单例，仅供测试隔离使用。
 *
 * @remarks
 * 先清空在飞队列的待执行任务，再丢弃单例：reset 前「已入队但尚未被出队」的任务不会被执行，
 * 避免上一个用例的残留调用在 reset 后仍落到旧 store 上。
 * **已进入执行的**任务不会被中断（不抢占）——旧闭包的出队循环在它结束后因队列已空自然退出。
 */
export function resetSerialQueueForTests(): void {
    clearActiveQueue?.()
    clearActiveQueue = null
    singleton = null
}


export interface SerialQueueAPI {
    /**
     * 把任务排入串行队列并返回其执行结果。
     *
     * @remarks
     * 失败隔离：任务自身的拒绝被 resolve / reject 分别接住，不会中断出队循环——后续任务照常执行；
     * 同时该拒绝原样交给本次调用的发起方 Promise。
     * 队列为空（无任务在飞行）时，入队即触发一次出队循环。
     *
     * @param task - 待执行的异步任务
     * @returns 与 task 同值的 Promise（成功同 resolve，失败同 reject）
     */
    runExclusive<T>(task: () => Promise<T>): Promise<T>
}

let singleton: SerialQueueAPI | null = null
/**
 * 获取串行队列的模块级单例（懒创建）。
 *
 * @remarks
 * 后续调用返回同一实例；测试经 {@link resetSerialQueueForTests} 重建。
 */
export function useSerialQueue(): SerialQueueAPI {
    if (!singleton) {
        singleton = createSerialQueue()
    }
    return singleton
}

function createSerialQueue(): SerialQueueAPI {
    const pendingTasks: Array<() => Promise<void>> = []
    let isDraining = false

    clearActiveQueue = () => {
        pendingTasks.length = 0
    }

    function runExclusive<T>(task: () => Promise<T>): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            pendingTasks.push(async () => {
                try {
                    resolve(await task())
                } catch (error) {
                    reject(error)
                }
            })
            if (!isDraining) void drainQueue()
        })
    }

    /**
     * 出队并逐个执行队列中的任务，直到队列清空。
     *
     * @remarks
     * isDraining 的复位放在 finally：任一任务抛出未捕获异常时也要复位，
     * 否则队列永久卡死、后续任务再也无法启动。
     */
    async function drainQueue(): Promise<void> {
        isDraining = true
        try {
            while (pendingTasks.length > 0) {
                await pendingTasks.shift()!()  // 此处执行头部任务
            }
        } finally {
            isDraining = false
        }
    }

    return { runExclusive }
}
