/**
 * 事件捕获者：全应用唯一的浏览器原生事件监听持有者。
 *
 * @remarks
 * 模型坐标只在采样时按当刻相机换算一次，随采样结果供本帧的全部分派复用；换算函数由装配层注入。
 * 移动挂在 window 上、离开仍挂容器：拖出画布要能继续采位，容器的边界只用来判命中。
 * 命中变化单独合成一条悬停事件：移动只表达位移，两者因此不共用一条查表。
 *
 * 单指针模型：全模块只维护一份按钮掩码与一个持有者 id，因此同一时刻只支持一个指针
 * （鼠标，或单独一根手指 / 一支笔）。多指并存时按键会混进同一份掩码；
 * 要支持多指，掩码得改成按 `pointerId` 分组，持有者也随之变成集合。
 */

import type { DispatchedInput, EventSkeleton, Hit, PointerKey, Point, EventRuntimeData } from './types'

import { useInputState } from './input_state'
import { hitsEqual } from './utils'

/** 模态对话框根与遮罩的识别选择器（仅用于覆盖层目标判定）。 */
const MODAL_DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"], .import-dialog-overlay, .export-dialog-overlay'

/** 按声明顺序排列：位掩码差分与投递都按它遍历（左、中、右）。 */
const BUTTON_ORDER: readonly PointerKey[] = ['left', 'middle', 'right']
/** DOM `event.buttons` 的位值：1 是左、2 是右、4 是中，与 `button` 的 0 / 1 / 2 序号不同。 */
const BUTTON_BITS: Readonly<Record<PointerKey, number>> = { left: 1, middle: 4, right: 2 }
/** 三个按钮位的并集：每次写掩码都只保留这三位，侧键等无关位直接丢弃。 */
const BUTTON_MASK_ALL = BUTTON_BITS.left | BUTTON_BITS.middle | BUTTON_BITS.right

/** 判定单击的最大位移（渲染坐标 px）；“拖着节点绕一圈再松手”不算点击。 */
const CLICK_MAX_MOVE = 8

/** 落在这些控件上的指针与键盘事件归控件自身处理。 */
const CONTROL_SELECTOR = 'input, textarea, select, button, [contenteditable]:not([contenteditable="false"])'

/** 画布上层可交互控件与覆盖层：指针落在这些目标上时不驱动画布预览与放置。 */
const POINTER_UI_SELECTOR = [
    CONTROL_SELECTOR,
    'a[href]',
    '[role="button"]',
    '[role="toolbar"]',
    MODAL_DIALOG_SELECTOR,
    '.permanent-toolbar',
    '.floating-window',
    '.notification-panel',
    '.nav-card',
    '.mode-toolbar',
].join(', ')

/** 外部依赖：本模块对外部世界的全部要求。 */
export interface CapturerDependencies {
    /** 监听挂载的元素；其边界也用来判定坐标是否落在画布内。 */
    container: HTMLElement
    /** 命中求值：按模型坐标查询，不知道容器有多大；画布外由捕获者按“未识别”处理。 */
    resolveHit(modelPosition: Point): Hit
    /** 渲染坐标 → 模型坐标：按采样当刻的相机换算，由装配层注入渲染层原语。 */
    toModelPosition(position: Point): Point
    /** 分派一条载体；返回是否被接住（键盘据此决定要不要拦浏览器默认）。 */
    dispatch(dispatched: DispatchedInput): boolean
    /** 是否求命中：为假时沿用上一次的命中结果；省略时恒求。 */
    shouldResolveHit?(): boolean
    /** 相机跟手这类连续消费方的无条件出口：每次移动都在本次事件分派之后调用一次；位置为渲染坐标（容器外可为负），不查表、不参与冲突判定。 */
    onPointerMove?(position: Point): void
}

/** 捕获者句柄。 */
export interface CapturerHandle {
    /** 解除全部监听，清空按钮掩码 / 按下记录 / 指针所有权 / 采样标记，并释放持有的指针捕获；不补投中止。 */
    detach(): void
    /** 为指定指针申请捕获；容器缺该 API（如 jsdom）时安全跳过。是否使用由调用方决定。 */
    capturePointer(pointerId: number): void
    /** 用当前指针位置重算并比较命中；图同步后由调用方触发，本模块不订阅任何外部变化。 */
    recomputeHit(): void
}

/** 一次掩码差分的结果。 */
interface ButtonDiff {
    /** 位从掩码里消失的按钮，已收尾。 */
    released: PointerKey[]
    /** 位在掩码里出现的按钮。 */
    pressed: PointerKey[]
}

/** 一次指针采样的结果：渲染坐标、模型坐标、命中与是否落在覆盖层上。模型坐标只在采样时换算一次。 */
interface PointerSample {
    renderedPosition: Point
    modelPosition: Point
    hit: Hit
    /** 事件目标是否落在画布上层的 UI 覆盖层（工具栏 / 浮窗 / 通知 / 导航卡等）。 */
    onOverlay: boolean
}

/**
 * 在容器上挂载唯一的输入监听。
 *
 * @param dependencies - 容器、命中求值、坐标换算、分派与移动出口
 * @returns 句柄：`detach` 解除监听，`capturePointer` 供外部申请指针捕获，`recomputeHit` 供图同步后重算命中
 */
export function attachEventCapturer(dependencies: CapturerDependencies): CapturerHandle {
    const { container } = dependencies
    const inputState = useInputState()

    /** 上一次采样的按钮位掩码：按钮在位状态的唯一依据。 */
    let buttonMask = 0

    /** 每个按钮按下那一刻的采样结果，只服务单击合成；没有记录的按钮不产单击。 */
    const presses = new Map<PointerKey, PointerSample>()

    /** 当前占住指针的 id；捕获丢失只认这一个，别人的捕获事件忽略。 */
    let holderPointerId: number | null = null

    /** 最近一次指针采样的命中；中止没有新采样时沿用它，也从侧面记录“是否采样过”。 */
    let lastHit: Hit | null = null

    /** 指针此刻是否在容器外：`pointerleave` 置真，回到容器内的下一次采样置假。 */
    let pointerOutside = false

    /** 外部经 `capturePointer` 申请过捕获的指针 id；detach 只释放这一个。 */
    let capturedPointerId: number | null = null

    function handlePointerDown(event: PointerEvent): void {
        if (isOverlayTarget(event.target)) return

        const button = buttonOf(event)
        if (button === undefined) return

        // 中键的默认行为是自动滚动；与语义无关，固定在入口拦
        if (button === 'middle') event.preventDefault()
        const probe = samplePointer(event)
        holderPointerId = event.pointerId ?? null // 测试用的事件没有 pointerId

        // 本次按钮的位只来自 `buttons`：它在真实事件里必含新按下的键，漏报时不猜也不补
        const diff = applyMask(maskOf(event.buttons))
        deliverReleases(diff.released, probe)
        deliverPresses(diff.pressed, probe)
    }

    function handlePointerMove(event: PointerEvent): void {
        const probe = samplePointer(event)

        // wasIdle 必须在 applyMask 之前读：applyMask 会改写 buttonMask
        // 掩码从 0 变为非 0 但没收到过按下（画布外按下后拖入）：只采纳掩码、不补投按下
        const wasIdle = buttonMask === 0
        const diff = applyMask(maskOf(event.buttons))

        deliverReleases(diff.released, probe)
        // 和弦里的后续按下只表现为带合并掩码的 pointermove，这里必须补投，否则 press / release 不成对
        // 覆盖层上的按下同样不补投：不把放置 / 预览动作交给画布工具
        if (!wasIdle && !probe.onOverlay) deliverPresses(diff.pressed, probe)

        // 覆盖层上只维持状态与手势收尾，不派发 move（add_node 等按 move 驱动预览）
        if (!probe.onOverlay) completeSkeletonAndDispatch({ device: 'pointer', form: 'move' }, probe)

        // 出口排在分派之后：位置取本次事件已写入输入状态的值，且不追加一条查表
        dependencies.onPointerMove?.(inputState.pointerState().position)
    }

    function handlePointerUp(event: PointerEvent): void {
        const button = buttonOf(event)
        if (button === undefined) return

        const probe = samplePointer(event)

        // 以 buttons 为准收尾：曾按住但已消失的按钮也在此一并投递；up 键本身必然消失
        const diff = applyMask(maskOf(event.buttons) & ~BUTTON_BITS[button])
        deliverReleases(diff.released, probe)

        // 全部按钮都已抬起：指针所有权到此结束，浏览器随后补发的 lostpointercapture 不是中止
        if (buttonMask === 0) {
            holderPointerId = null
            capturedPointerId = null
        }
    }

    function handleDoubleClick(event: MouseEvent): void {
        if (isOverlayTarget(event.target)) return

        // 原生双击的时间与位移阈值由系统给，这里只补命中与修饰键
        const probe = samplePointer(event)
        completeSkeletonAndDispatch({ device: 'pointer', key: 'left', form: 'double-click' }, probe)
    }

    function handleWheel(event: WheelEvent): void {
        if (isOverlayTarget(event.target)) return

        event.preventDefault()
        const probe = samplePointer(event)
        completeSkeletonAndDispatch({ device: 'pointer', form: 'wheel' }, probe, normalizeWheelDelta(event))
    }

    function handleKeyDown(event: KeyboardEvent): void {
        if (isControlTarget(event.target)) return

        const key = normalizeKey(event.key)

        // 单独按 Alt 会让浏览器进入菜单模式，之后 keyup 收不到，绑定全部失联
        if (key === 'alt') event.preventDefault()
        // 长按产生的重复按下不算新的一次按下
        if (event.repeat) return

        if (isModifierKey(key)) inputState.pressModifier(key)

        // 键盘没有新的指针采样：用输入状态里最后已知的渲染坐标换算一次
        const sample = sampleFromState()
        if (completeSkeletonAndDispatch({ device: 'key', key, form: 'press' }, sample)) event.preventDefault()
    }

    function handleKeyUp(event: KeyboardEvent): void {
        const key = normalizeKey(event.key)

        // 修饰键记账不受控件守卫限制：焦点进入输入框后，仍要能摘掉画布按下时留下的修饰键
        if (isModifierKey(key)) inputState.releaseModifier(key)
        if (isControlTarget(event.target)) return

        const sample = sampleFromState()
        completeSkeletonAndDispatch({ device: 'key', key, form: 'release' }, sample)
    }

    function handleLostPointerCapture(event: PointerEvent): void {
        if (event.target !== container) return
        if (holderPointerId === null || event.pointerId !== holderPointerId) return
        // 没有按住键时的捕获丢失是正常松开的尾巴，不当中止
        if (buttonMask === 0) return
        handleAbort()
    }

    /** 指针被系统中止：只对当前持有指针生效，没有持有者时忽略（窗口失焦另走无条件中止）。 */
    function handlePointerCancel(event: PointerEvent): void {
        if (holderPointerId === null || event.pointerId !== holderPointerId) return
        handleAbort()
    }

    /** 指针离开容器：命中归零、画布内外翻假并广播；位置保留，回到容器内由后续采样恢复。 */
    function handlePointerLeave(): void {
        pointerOutside = true
        const previous = inputState.pointerState()
        inputState.markPointerOutside()

        emitHoverIfChanged(previous.hit, { ...sampleFromState(), hit: { kind: 'unknown' } })
    }

    /** 三个收尾源（指针被系统中止、捕获丢失、窗口失焦）共用：每个仍按住的按钮各投一条中止。 */
    function handleAbort(): void {
        const held = BUTTON_ORDER.filter((button) => isButtonHeld(buttonMask, button))
        const sample = sampleFromState()

        // 没有采样过：只清状态，不投递，否则会凭空造出一次终结
        if (lastHit !== null) {
            for (const button of held) {
                completeSkeletonAndDispatch({ device: 'pointer', key: button, form: 'abort' }, sample)
            }
        }

        buttonMask = 0
        presses.clear()
        holderPointerId = null
        capturedPointerId = null
        lastHit = null

        inputState.clearModifiers()
        resetHitAndEmitHover(sample)
    }

    // ── 私有函数 ──

    /**
     * 补全条件侧、组装运行期观测，一并投出分派载体。
     *
     * @remarks
     * 条件来自输入状态对骨架的补全。观测由采样结果（渲染坐标、模型坐标、命中）与本次滚动量构成：
     * 模型坐标取自采样结果，不再在此处换算。滚动量是本次事件专属：只有滚轮传入非 0，其余形态恒为 0。
     * 键盘分支的 `key` 取骨架里的键（非键盘事件为空串），`modifiers` 取输入状态补全后的修饰键。
     *
     * @returns 分派结果：true 表示被某条绑定接住
     */
    function completeSkeletonAndDispatch(skeleton: EventSkeleton, sample: PointerSample, delta = 0): boolean {
        const pattern = inputState.completePattern(skeleton)
        const data: EventRuntimeData = {
            pointer: {
                renderedPosition: sample.renderedPosition,
                modelPosition: sample.modelPosition,
                hit: sample.hit,
                wheelDelta: delta,
            },
            key: {
                key: skeleton.device === 'key' ? skeleton.key : '',
                modifiers: inputState.modifiersOf(skeleton),
            },
        }
        return dependencies.dispatch({ pattern, data })
    }

    /**
     * 采样指针位置与命中并写进输入状态；键盘事件不经过这里。
     *
     * @remarks
     * 每次鼠标事件都被调用，保证输入状态的命中与位置总是最新的；模型坐标在此按当刻相机换算一次。
     * 输入状态只收渲染坐标、命中与是否在画布内，模型坐标随采样结果交给本帧的全部分派复用。
     * 命中变化时先补投一条悬停，再让调用方投递本次事件。
     */
    function samplePointer(event: MouseEvent): PointerSample {
        const bounds = container.getBoundingClientRect()
        // 视口坐标 → 渲染坐标：不做 CSS 变换校正，与 Cytoscape 的坐标尺度一致
        const renderedPosition = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
        const modelPosition = dependencies.toModelPosition(renderedPosition)
        const onOverlay = isOverlayTarget(event.target)
        const inside = !onOverlay && isInsideContainer(renderedPosition, bounds)
        pointerOutside = !inside

        const previous = inputState.pointerState()

        // 命中只服务悬停：跳过时沿用上一次结果，避免拖拽期间每帧都做一次命中测试
        const hit: Hit = !inside
            ? { kind: 'unknown' }
            : (dependencies.shouldResolveHit?.() ?? true)
              ? dependencies.resolveHit(modelPosition)
              : previous.hit

        inputState.setPointerState(renderedPosition, hit, inside)
        lastHit = hit

        const sample: PointerSample = { renderedPosition, modelPosition, hit, onOverlay }
        emitHoverIfChanged(previous.hit, sample)

        return sample
    }

    /** 由输入状态的最后已知状态构造采样结果，模型坐标按当刻相机换算一次；无新采样的分派共用。 */
    function sampleFromState(): PointerSample {
        const { position, hit } = inputState.pointerState()
        return {
            renderedPosition: position,
            modelPosition: dependencies.toModelPosition(position),
            hit,
            onOverlay: false,
        }
    }

    /** 命中归零并补投悬停：指示器已经不指向任何元素。 */
    function resetHitAndEmitHover(sample: PointerSample): void {
        const previous = inputState.pointerState()
        inputState.resetHit()

        emitHoverIfChanged(previous.hit, { ...sample, hit: { kind: 'unknown' } })
    }

    /** 与上一份命中比较，变了就投一条悬停：观测的是采样结果当刻的命中。 */
    function emitHoverIfChanged(previousHit: Hit, sample: PointerSample): void {
        if (hitsEqual(previousHit, sample.hit)) return

        completeSkeletonAndDispatch({ device: 'pointer', form: 'hover' }, sample)
    }

    /** 逐个投递按下；同时记下单击所需的采样结果。 */
    function deliverPresses(buttons: readonly PointerKey[], probe: PointerSample): void {
        for (const button of buttons) {
            presses.set(button, probe)
            completeSkeletonAndDispatch({ device: 'pointer', key: button, form: 'press' }, probe)
        }
    }

    /** 先投松开；同一按钮满足单击判据时，随后再投一条单击。 */
    function deliverReleases(buttons: readonly PointerKey[], probe: PointerSample): void {
        for (const button of buttons) {
            const press = presses.get(button)
            presses.delete(button)

            completeSkeletonAndDispatch({ device: 'pointer', key: button, form: 'release' }, probe)

            if (press === undefined || !isClick(press, probe)) continue
            completeSkeletonAndDispatch({ device: 'pointer', key: button, form: 'click' }, probe)
        }
    }

    /** 按下与松开是否算同一次单击：元素相同（命中相等）且位移小于阈值；落在覆盖层上的松手不算。 */
    function isClick(pressed: PointerSample, released: PointerSample): boolean {
        if (pressed.onOverlay || released.onOverlay) return false
        if (!hitsEqual(pressed.hit, released.hit)) return false

        const dx = released.renderedPosition.x - pressed.renderedPosition.x
        const dy = released.renderedPosition.y - pressed.renderedPosition.y
        return Math.hypot(dx, dy) < CLICK_MAX_MOVE
    }

    /** 差分出被收尾与新按下的按钮，并推进掩码。 */
    function applyMask(nextMask: number): ButtonDiff {
        const released: PointerKey[] = []
        const pressed: PointerKey[] = []

        for (const button of BUTTON_ORDER) {
            const wasHeld = isButtonHeld(buttonMask, button)
            const isHeld = isButtonHeld(nextMask, button)

            if (wasHeld && !isHeld) released.push(button)
            if (!wasHeld && isHeld) pressed.push(button)
        }

        buttonMask = nextMask & BUTTON_MASK_ALL
        return { released, pressed }
    }

    /** 掩码里该按钮是否置位。 */
    function isButtonHeld(mask: number, button: PointerKey): boolean {
        return (mask & BUTTON_BITS[button]) !== 0 // 注意这里是 !== 0 而不是 === 1
    }

    /** DOM 的 `button` 是序号（0 / 1 / 2），不是位值；侧键与额外键没有语义，返回 undefined。 */
    function buttonOf(event: MouseEvent): PointerKey | undefined {
        return BUTTON_ORDER[event.button]
    }

    /** 坐标是否落在容器边界内；边界只能在这里判，`resolveHit` 只认坐标，不知道容器多大。 */
    function isInsideContainer(position: Point, bounds: DOMRect): boolean {
        return position.x >= 0 && position.y >= 0 && position.x <= bounds.width && position.y <= bounds.height
    }

    /**
     * 事件目标是否落在画布上层的 UI 覆盖层。
     *
     * @remarks
     * 可交互控件与已知覆盖层（即使被放入容器子树）都算；其余容器子树是画布本身，
     * 容器祖先（页面外壳）与文档根不算覆盖层。其余 Element 目标视为覆盖层 UI。
     *
     * @param target - 事件目标
     * @returns 位于覆盖层上时为 true
     */
    function isOverlayTarget(target: EventTarget | null): boolean {
        if (!(target instanceof Element)) return false
        if (target.closest(POINTER_UI_SELECTOR) !== null) return true
        if (container.contains(target)) return false
        if (target === document.documentElement || target === document.body) return false
        if (target.contains(container)) return false
        return true
    }

    container.addEventListener('pointerdown', handlePointerDown)
    container.addEventListener('pointerleave', handlePointerLeave)
    container.addEventListener('dblclick', handleDoubleClick)
    // 非 passive 才能拦下浏览器默认滚动
    container.addEventListener('wheel', handleWheel, { passive: false })
    container.addEventListener('contextmenu', suppressContextMenu)
    // 在 window 收移动、松开与中止：指针可能移出画布，采样与收尾都得继续
    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    window.addEventListener('lostpointercapture', handleLostPointerCapture)
    window.addEventListener('blur', handleAbort)
    // 捕获阶段：抢在浏览器把 Alt 解释成菜单聚焦之前
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('keyup', handleKeyUp, true)

    function detach(): void {
        container.removeEventListener('pointerdown', handlePointerDown)
        container.removeEventListener('pointerleave', handlePointerLeave)
        container.removeEventListener('wheel', handleWheel)
        container.removeEventListener('contextmenu', suppressContextMenu)
        container.removeEventListener('dblclick', handleDoubleClick)

        window.removeEventListener('pointermove', handlePointerMove)
        window.removeEventListener('pointerup', handlePointerUp)
        window.removeEventListener('pointercancel', handlePointerCancel)
        window.removeEventListener('lostpointercapture', handleLostPointerCapture)
        window.removeEventListener('blur', handleAbort)
        window.removeEventListener('keydown', handleKeyDown, true)
        window.removeEventListener('keyup', handleKeyUp, true)

        // 销毁即销毁：清空内部状态、释放仍持有的捕获，不补投中止
        if (capturedPointerId !== null && typeof container.releasePointerCapture === 'function') {
            container.releasePointerCapture(capturedPointerId)
        }
        buttonMask = 0
        presses.clear()
        holderPointerId = null
        capturedPointerId = null
        lastHit = null
        pointerOutside = false
    }

    function capturePointer(pointerId: number): void {
        if (typeof container.setPointerCapture !== 'function') return
        container.setPointerCapture(pointerId)
        capturedPointerId = pointerId
    }

    function recomputeHit(): void {
        // 从未采样、或指针在容器外：没有可信坐标，不得凭空造出命中
        if (lastHit === null || pointerOutside) return

        const sample = sampleFromState()
        const probe = dependencies.resolveHit(sample.modelPosition)

        // 重算并比较：命中没变就不广播，图同步后的大多数重算都落在这里
        if (hitsEqual(probe, sample.hit)) return
        inputState.setPointerState(sample.renderedPosition, probe, inputState.pointerState().insideCanvas)
        completeSkeletonAndDispatch({ device: 'pointer', form: 'hover' }, { ...sample, hit: probe })
    }

    return { detach, capturePointer, recomputeHit }
}

function suppressContextMenu(event: Event): void {
    event.preventDefault()
}

/** 把不同设备的滚动量折成同一量级：按行 ×16、按页 ×100，按像素原样。 */
function normalizeWheelDelta(event: WheelEvent): number {
    if (event.deltaMode === 1) return event.deltaY * 16
    if (event.deltaMode === 2) return event.deltaY * 100
    return event.deltaY
}

/** 把 DOM `buttons` 值截到左、中、右三位，其余位丢弃。 */
function maskOf(buttons: number | undefined): number {
    return typeof buttons === 'number' ? buttons & BUTTON_MASK_ALL : 0
}

function isModifierKey(key: string): boolean {
    return key === 'ctrl' || key === 'alt' || key === 'shift'
}

/**
 * 键名归一：把浏览器的 `KeyboardEvent.key` 收成稳定名字。
 *
 * @remarks
 * 只处理跨浏览器拼写不一致的几个：空格、Esc、Control；其余统一小写，
 * 这样 `Shift` 与 `shift` 不会成为两个键。
 */
function normalizeKey(raw: string): string {
    if (raw === ' ' || raw === 'Spacebar') return 'space'
    if (raw === 'Esc') return 'escape'
    if (raw === 'Control') return 'ctrl'
    return raw.toLowerCase()
}

/** 控件（输入框、按钮等）内的按键归控件所有，不产事件；`contenteditable="false"` 不算可编辑。 */
function isControlTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false
    return target.closest(CONTROL_SELECTOR) !== null
}
