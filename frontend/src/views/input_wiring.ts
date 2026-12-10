/**
 * 输入接线：把分派器、事件捕获者与绑定反馈收成一个可挂载 / 释放的组合对象。
 *
 * @remarks
 * 视图拿到 `mount` / `dispose` 两个出口，挂载与释放顺序固定在本模块内部。
 * 本模块不认识相机能力与全局绑定表：移动出口由视图注入回调，
 * 相机跟手在哪实现、全局表由谁构建与注入，都留在装配层。
 * 命中查询取自渲染层单例，坐标换算由视图注入后透传给捕获者。
 * 渲染层与工具层直接取单例：本模块只服务这一个视图，不再把它们作为参数转发。
 */

import type { FlashFeedback } from '@/feature-tools/ui/binding-ui/feedback/flash_feedback'
import type { CapturerHandle } from '@/input/event_capturer'
import type { Point } from '@/input/types'

import { useRenderer } from '@/cytoscape/useRenderer'
import { useToolMediator } from '@/feature-tools/mediator'
import { createFlashFeedback } from '@/feature-tools/ui/binding-ui/feedback/flash_feedback'
import { DATA_INTEGRITY_PREFIX } from '@/graph/utils/data_integrity_reporter'
import { createDispatcher } from '@/input/binding_dispatcher'
import { attachEventCapturer } from '@/input/event_capturer'
import { useInputState } from '@/input/input_state'

/** 输入接线对视图的全部要求。 */
interface InputWiringDependencies {
    /** 画布容器；挂载时才读取，容器尚未渲染时返回 null。 */
    container(): HTMLElement | null
    /** 无条件执行出口：每次移动在分派之后调用，指针在容器外时同样调用。 */
    onPointerMove(position: Point): void
    /** 渲染坐标 → 模型坐标；由视图注入渲染层原语，透传给捕获者。 */
    toModelPosition(position: Point): Point
    /** 是否求命中：由装配层决定，平移会话中可跳过；省略时恒求。 */
    shouldResolveHit?(): boolean
}

/** 输入通路的两个出口。 */
interface InputWiring {
    /** 清零输入状态、创建反馈实例并挂载捕获者。 */
    mount(): void
    /** 解绑捕获者并销毁反馈实例；未挂载时安全。 */
    dispose(): void
}

/**
 * 创建输入通路的挂载 / 释放组合对象。
 *
 * @remarks
 * 挂载顺序：先清零输入状态，再创建反馈实例，最后挂载捕获者。
 * 重复 `mount()` 先释放旧的反馈实例与捕获者再挂新的，同一时刻各只有一个。
 * 容器缺失时只走开发者通道报告，不挂载捕获者。
 *
 * @param dependencies - 画布容器、移动出口与坐标换算
 * @returns `mount` 挂载，`dispose` 释放
 */
export function useInputWiring(dependencies: InputWiringDependencies): InputWiring {
    const renderer = useRenderer()
    const mediator = useToolMediator()

    let capturer: CapturerHandle | null = null
    let globalFlashFeedback: FlashFeedback | null = null

    const dispatcher = createDispatcher({
        activeBindings: () => mediator.activeBindings(),
        reportRejection: reportInputRejection,
        presentFeedback: (payload, scope) => {
            // 工具作用域当前没有反馈接收者，丢弃；不为它创建空实例
            if (scope === 'global') globalFlashFeedback?.show(payload.text, payload.durationMs)
        },
    })

    function mount(): void {
        const inputState = useInputState()
        inputState.clearModifiers()
        inputState.resetHit()

        // 反馈只订阅通知模块、不依赖容器，故先于容器检查创建；重复挂载先释放旧实例
        globalFlashFeedback?.dispose()
        globalFlashFeedback = createFlashFeedback()

        const container = dependencies.container()
        if (container === null) {
            reportInputRejection(new Error('画布容器缺失：输入捕获者未挂载'))
            return
        }

        capturer?.detach()
        capturer = attachEventCapturer({
            container,
            resolveHit: (modelPosition) => renderer.resolveHit(modelPosition),
            toModelPosition: dependencies.toModelPosition,
            shouldResolveHit: dependencies.shouldResolveHit,
            dispatch: (dispatched) => dispatcher.dispatch(dispatched),
            onPointerMove: dependencies.onPointerMove,
        })
    }

    function dispose(): void {
        capturer?.detach()
        capturer = null
        globalFlashFeedback?.dispose()
        globalFlashFeedback = null
    }

    return { mount, dispose }
}

/** 输入通路两类异常（处理函数拒绝、容器缺失）共用的开发者通道上报出口。 */
function reportInputRejection(reason: unknown): void {
    console.error(`${DATA_INTEGRITY_PREFIX} [INPUT_REJECTED] 输入绑定的处理函数抛出了未捕获异常：`, reason)
}
