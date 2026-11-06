/**
 * 输入接线：把分派器、事件捕获者与绑定反馈收成一个可挂载 / 释放的组合对象。
 *
 * @remarks
 * 视图只拿到 `mount` / `dispose` 两个出口，挂载与释放的顺序固定在本模块内部。
 * 分派器与捕获者不对外暴露：分派器只交给捕获者作为执行出口。
 */

import type { CapturerHandle } from '@/input/event_capturer'
import type { Binding, HitProbe, Point } from '@/input/types'

import { createDispatcher } from '@/input/binding_dispatcher'
import { attachEventCapturer } from '@/input/event_capturer'
import { useInputState } from '@/input/input_state'
import { DATA_INTEGRITY_PREFIX } from '@/graph/utils/data_integrity_reporter'
import { attachFlashFeedback, detachFlashFeedback } from '@/feature-tools/ui-feedback/flash_feedback'

/** 输入接线对外部世界的全部要求。 */
interface InputWiringDependencies {
    /** 画布容器；挂载时才读取，容器尚未渲染时返回 null。 */
    container(): HTMLElement | null
    /** 容器局部坐标到命中结果的查询；由调用方从渲染层取出。 */
    resolveHit(position: Point): HitProbe
    /** 此刻激活的绑定；由调用方从工具中介者取出。 */
    activeBindings(): readonly Binding[]
}

/** 输入通路的两个出口。 */
interface InputWiring {
    /** 清零输入状态、注册反馈并挂载捕获者。 */
    mount(): void
    /** 解绑捕获者并注销反馈；未挂载时安全。 */
    dispose(): void
}

/**
 * 创建输入通路的挂载 / 释放组合对象。
 *
 * @remarks
 * 挂载顺序：清零输入状态 → 注册反馈 → 挂载捕获者。
 * 重复 `mount()` 先解绑旧捕获者再挂新的，同一时刻只有一个捕获者。
 * 容器缺失时只走开发者通道报告，不挂载捕获者。
 *
 * @param dependencies - 容器、命中查询与激活绑定
 * @returns `mount` 挂载，`dispose` 释放
 */
export function useInputWiring(dependencies: InputWiringDependencies): InputWiring {
    const dispatcher = createDispatcher({
        activeBindings: dependencies.activeBindings,
        reportRejection: reportInputRejection,
    })

    let capturer: CapturerHandle | null = null

    function mount(): void {
        const inputState = useInputState()
        inputState.clearModifiers()
        inputState.resetHit()

        // 反馈只看输入状态、不看容器，故先于容器检查注册
        attachFlashFeedback()

        const container = dependencies.container()
        if (container === null) {
            reportInputRejection(new Error('画布容器缺失：输入捕获者未挂载'))
            return
        }

        capturer?.detach()
        capturer = attachEventCapturer({
            container,
            resolveHit: dependencies.resolveHit,
            dispatch: (event) => dispatcher.dispatch(event),
        })
    }

    function dispose(): void {
        capturer?.detach()
        capturer = null
        detachFlashFeedback()
    }

    return { mount, dispose }
}

/** 输入通路两类异常（处理函数拒绝、容器缺失）共用的开发者通道上报出口。 */
function reportInputRejection(reason: unknown): void {
    console.error(`${DATA_INTEGRITY_PREFIX} [INPUT_REJECTED] 输入绑定的处理函数抛出了未捕获异常：`, reason)
}
