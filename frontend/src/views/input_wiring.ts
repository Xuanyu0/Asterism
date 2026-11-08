/**
 * 输入接线：把相机能力、全局绑定表、分派器、事件捕获者与绑定反馈收成一个可挂载 / 释放的组合对象。
 *
 * @remarks
 * 视图只拿到 `mount` / `dispose` 两个出口，挂载与释放的顺序固定在本模块内部；
 * 相机能力与全局表都在本模块内创建，视图只提供画布容器。
 * 渲染层与工具层直接取单例：本模块只服务这一个视图，不再把它们作为参数转发。
 * 相机跟手不在此判断：捕获者的移动出口原样转给相机能力，是否在平移由能力自己回答。
 */

import type { CapturerHandle } from '@/input/event_capturer'
import type { Viewport } from '@/feature-tools/capabilities/viewport'

import { useRenderer } from '@/cytoscape/useRenderer'
import { createViewport } from '@/feature-tools/capabilities/viewport'
import { createGlobalBindingsOfCanvas } from '@/feature-tools/global_bindings_of_canvas'
import { useToolMediator } from '@/feature-tools/mediator'
import { attachFlashFeedback, detachFlashFeedback } from '@/feature-tools/ui-feedback/flash_feedback'
import { DATA_INTEGRITY_PREFIX } from '@/graph/utils/data_integrity_reporter'
import { createDispatcher } from '@/input/binding_dispatcher'
import { attachEventCapturer } from '@/input/event_capturer'
import { useInputState } from '@/input/input_state'

/** 输入接线对视图的全部要求。 */
interface InputWiringDependencies {
    /** 画布容器；挂载时才读取，容器尚未渲染时返回 null。 */
    container(): HTMLElement | null
}

/** 输入通路的两个出口。 */
interface InputWiring {
    /** 清零输入状态、注册反馈、注入全局表并挂载捕获者。 */
    mount(): void
    /** 解绑捕获者并注销反馈；未挂载时安全。 */
    dispose(): void
}

/**
 * 创建输入通路的挂载 / 释放组合对象。
 *
 * @remarks
 * 挂载顺序：清零输入状态 → 注册反馈 → 注入全局表 → 挂载捕获者。
 * 全局表只注入一次：重复挂载（HMR / 路由重建）沿用已注入的那张。
 * 重复 `mount()` 先解绑旧捕获者再挂新的，同一时刻只有一个捕获者。
 * 容器缺失时只走开发者通道报告，不挂载捕获者。
 *
 * @param dependencies - 只含画布容器
 * @returns `mount` 挂载，`dispose` 释放
 */
export function useInputWiring(dependencies: InputWiringDependencies): InputWiring {
    const renderer = useRenderer()
    const mediator = useToolMediator()
    const viewport = useCamera(renderer)

    const dispatcher = createDispatcher({
        activeBindings: () => mediator.activeBindings(),
        reportRejection: reportInputRejection,
    })

    let capturer: CapturerHandle | null = null

    function mount(): void {
        const inputState = useInputState()
        inputState.clearModifiers()
        inputState.resetHit()

        // 反馈只看输入状态、不看容器，故先于容器检查注册
        attachFlashFeedback()

        // 全局表的内容与容器无关：容器缺失时表仍然成立，只是没人投递事件
        if (!mediator.hasGlobalBindings()) {
            mediator.setGlobalBindings(createGlobalBindingsOfCanvas({ viewport }))
        }

        const container = dependencies.container()
        if (container === null) {
            reportInputRejection(new Error('画布容器缺失：输入捕获者未挂载'))
            return
        }

        capturer?.detach()
        capturer = attachEventCapturer({
            container,
            resolveHit: (position) => renderer.resolveHit(position),
            dispatch: (event) => dispatcher.dispatch(event),
            onPointerMove: (position) => viewport.followPan(position),
        })
    }

    function dispose(): void {
        capturer?.detach()
        capturer = null
        detachFlashFeedback()
    }

    return { mount, dispose }
}

/** 相机能力的模块级实例；null 表示尚未创建。 */
let camera: Viewport | null = null

/**
 * 取全应用唯一的相机能力。
 *
 * @remarks
 * 必须是模块级实例：全局表只注入一次，重复挂载时若换新实例，表里开的是旧会话、
 * 移动出口喂的是新实例，平移会静默失效。
 *
 * @param renderer - 渲染层单例，三个原语都是延后求值，创建时尚未挂载也可安全持有
 * @returns 相机能力实例
 */
function useCamera(renderer: ReturnType<typeof useRenderer>): Viewport {
    if (camera === null) {
        camera = createViewport({
            getZoom: () => renderer.getZoom(),
            panBy: (delta) => renderer.panBy(delta),
            zoomTo: (level, anchor) => renderer.zoomTo(level, anchor),
        })
    }

    return camera
}

/** 输入通路两类异常（处理函数拒绝、容器缺失）共用的开发者通道上报出口。 */
function reportInputRejection(reason: unknown): void {
    console.error(`${DATA_INTEGRITY_PREFIX} [INPUT_REJECTED] 输入绑定的处理函数抛出了未捕获异常：`, reason)
}
