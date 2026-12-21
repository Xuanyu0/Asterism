/**
 * event_capturer 的单元测试：掩码差分、形态合成、中止与键盘归一。
 *
 * @remarks
 * jsdom 26 没有 `PointerEvent` 构造器与指针捕获 API：用例用 `MouseEvent` 补 `pointerId`
 * 与假容器驱动，捕获入口只验证“缺 API 时安全跳过”。
 * 分派载体同时带条件侧与观测侧；坐标换算在测试里按恒等注入。
 */

import { attachEventCapturer } from './event_capturer'
import { useInputState } from './input_state'
import { useInputStateNotifier } from './input_state_notifier'

import type { CapturerHandle } from './event_capturer'
import type { DispatchedInput, EventPattern, Hit, InputObservation, Point } from './types'

const CONTAINER_SIZE = 200

interface Harness {
    container: HTMLDivElement
    events: DispatchedInput[]
    /** 无条件出口每次收到的位置，按调用顺序。 */
    moves: Point[]
    /** 分派与出口的调用顺序，用来验证出口排在分派之后。 */
    order: string[]
    handle: CapturerHandle
    setHit(hit: Hit): void
    setAccepted(accepted: boolean): void
    /** 命中查询的累计调用次数 */
    hitCalls(): number
    /** 控制是否允许求命中 */
    setResolveHit(enabled: boolean): void
}

interface PointerOptions {
    clientX?: number
    clientY?: number
    button?: number
    buttons?: number
    pointerId?: number
}

let harness: Harness

function createHarness(): Harness {
    const container = document.createElement('div')
    document.body.append(container)
    container.getBoundingClientRect = () =>
        ({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            width: CONTAINER_SIZE,
            height: CONTAINER_SIZE,
            right: CONTAINER_SIZE,
            bottom: CONTAINER_SIZE,
            toJSON: () => ({}),
        }) as DOMRect

    let hit: Hit = { kind: 'unknown' }
    let accepted = true
    let resolveHitEnabled = true
    let resolveHitCalls = 0
    const events: DispatchedInput[] = []
    const moves: Point[] = []
    const order: string[] = []
    const handle = attachEventCapturer({
        container,
        resolveHit: () => {
            resolveHitCalls++
            return hit
        },
        toModelPosition: (position) => position,
        shouldResolveHit: () => resolveHitEnabled,
        dispatch: (dispatched) => {
            events.push(dispatched)
            order.push('dispatch')
            return accepted
        },
        onPointerMove: (position) => {
            moves.push(position)
            order.push('move-outlet')
        },
    })

    return {
        container,
        events,
        moves,
        order,
        handle,
        setHit: (next) => {
            hit = next
        },
        setAccepted: (next) => {
            accepted = next
        },
        hitCalls: () => resolveHitCalls,
        setResolveHit: (enabled) => {
            resolveHitEnabled = enabled
        },
    }
}

// 和弦的按下与单键松开只能用 pointermove 的掩码表达，pointerdown / pointerup 只对应首个按下与最后一个松开
function pointerEvent(type: string, options: PointerOptions = {}): PointerEvent {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: options.clientX ?? 0,
        clientY: options.clientY ?? 0,
        button: options.button ?? 0,
        buttons: options.buttons ?? 0,
    })
    Object.defineProperty(event, 'pointerId', { value: options.pointerId ?? 1 })

    return event as unknown as PointerEvent
}

function keyboardEvent(type: 'keydown' | 'keyup', key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...options })
}

function wheelEvent(options: WheelEventInit): WheelEvent {
    return new WheelEvent('wheel', { bubbles: true, cancelable: true, ...options })
}

function forms(events: readonly DispatchedInput[]): string[] {
    return events.map((dispatched) => dispatched.pattern.form)
}

function keys(events: readonly DispatchedInput[]): (string | undefined)[] {
    return events.map((dispatched) => ('key' in dispatched.pattern ? dispatched.pattern.key : undefined))
}

function hitKinds(events: readonly DispatchedInput[]): (string | undefined)[] {
    return events.map((dispatched) => ('hitKind' in dispatched.pattern ? dispatched.pattern.hitKind : undefined))
}

function eventsOfForm(form: EventPattern['form']): DispatchedInput[] {
    return harness.events.filter((dispatched) => dispatched.pattern.form === form)
}

describe('event_capturer', () => {
    beforeEach(() => {
        const state = useInputState()
        state.clearModifiers()
        // 位置、命中与画布内外一次写全，setPointerState 已经清掉上一次用例残留的命中
        state.setPointerState({ x: 0, y: 0 }, { kind: 'unknown' }, true)
        harness = createHarness()
    })

    afterEach(() => {
        harness.handle.detach()
        harness.container.remove()
    })

    test('和弦按下：两个按钮各一条按下，按左 → 中 → 右排序', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 3 }))

        expect(keys(eventsOfForm('press'))).toEqual(['left', 'right'])
        expect(eventsOfForm('release')).toHaveLength(0)
    })

    test('和弦中单键松开：只收尾该键，另一键仍按住', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 3 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 2 }))

        expect(keys(eventsOfForm('press'))).toEqual(['left', 'right'])

        const releases = eventsOfForm('release')
        expect(releases).toHaveLength(1)
        expect(releases[0]?.pattern).toMatchObject({ key: 'left' })
    })

    test('画布外按下后拖入：只采纳掩码，不伪造按下', () => {
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10, buttons: 1 }))

        expect(eventsOfForm('press')).toHaveLength(0)

        harness.container.dispatchEvent(pointerEvent('pointerup', { button: 0, buttons: 0 }))
        expect(forms(harness.events)).toEqual(['move', 'release'])
    })

    test('跳过命中：沿用上一次结果，不再查询命中', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))
        expect(harness.hitCalls()).toBe(1)

        harness.setResolveHit(false)
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 20, clientY: 20 }))

        expect(harness.hitCalls()).toBe(1)
        expect(hitKinds(eventsOfForm('hover'))).toEqual(['node'])
        expect(useInputState().pointerState().hit).toEqual({ kind: 'node', id: 'n1' })
    })

    test('最后一次松开才投递松开；每个按下恰好一个终结', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 3 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 2 }))
        expect(keys(eventsOfForm('release'))).toEqual(['left'])

        harness.container.dispatchEvent(pointerEvent('pointerup', { button: 2, buttons: 0 }))
        expect(keys(eventsOfForm('release'))).toEqual(['left', 'right'])
        expect(eventsOfForm('press')).toHaveLength(2)
    })

    test('松开时把曾按住但已消失的按钮一并投递，顺序为左 → 中 → 右', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 5 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 7 }))

        harness.container.dispatchEvent(pointerEvent('pointerup', { button: 2, buttons: 0 }))

        expect(keys(eventsOfForm('release'))).toEqual(['left', 'middle', 'right'])
    })

    test('中止：指针被系统中止时，每个按住键各一条，之后不再产生事件', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { buttons: 3 }))

        harness.container.dispatchEvent(pointerEvent('pointercancel', { buttons: 0 }))

        expect(keys(eventsOfForm('press'))).toEqual(['left', 'right'])
        expect(keys(eventsOfForm('abort'))).toEqual(['left', 'right'])
        expect(eventsOfForm('release')).toHaveLength(0)

        harness.container.dispatchEvent(pointerEvent('pointerup', { button: 0, buttons: 0 }))
        expect(eventsOfForm('release')).toHaveLength(0)
    })

    test('中止：捕获丢失只认容器自己的、且 pointerId 与按住者一致', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1, pointerId: 4 }))

        harness.container.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 9 }))
        expect(eventsOfForm('abort')).toHaveLength(0)

        harness.container.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 4 }))
        expect(keys(eventsOfForm('abort'))).toEqual(['left'])
    })

    test('中止：窗口失焦同样收尾按住键', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 2, buttons: 2 }))

        window.dispatchEvent(new Event('blur'))

        expect(keys(eventsOfForm('abort'))).toEqual(['right'])
    })

    test('中止：pointercancel 只对当前持有的指针生效', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1, pointerId: 4 }))

        harness.container.dispatchEvent(pointerEvent('pointercancel', { pointerId: 9 }))
        expect(eventsOfForm('abort')).toHaveLength(0)

        harness.container.dispatchEvent(pointerEvent('pointercancel', { pointerId: 4 }))
        expect(keys(eventsOfForm('abort'))).toEqual(['left'])
    })

    test('正常松开后的隐式捕获丢失不当中止，修饰键与命中保留', () => {
        const state = useInputState()
        state.pressModifier('ctrl')
        harness.setHit({ kind: 'node', id: 'n1' })

        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointerup', { button: 0, buttons: 0 }))
        harness.container.dispatchEvent(pointerEvent('lostpointercapture', { pointerId: 1 }))

        expect(eventsOfForm('abort')).toHaveLength(0)
        expect(state.modifierState()).toBe('ctrl')
        expect(state.pointerState().hit).toEqual({ kind: 'node', id: 'n1' })
    })

    test('指针离开容器：命中归零、画布内外翻假，重算命中不复活', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))
        expect(useInputState().pointerState().hit).toEqual({ kind: 'node', id: 'n1' })

        harness.container.dispatchEvent(new MouseEvent('pointerleave'))

        expect(useInputState().pointerState()).toMatchObject({
            hit: { kind: 'unknown' },
            position: { x: 10, y: 10 },
            insideCanvas: false,
        })
        expect(hitKinds(eventsOfForm('hover'))).toEqual(['node', 'unknown'])

        harness.handle.recomputeHit()
        expect(useInputState().pointerState().hit).toEqual({ kind: 'unknown' })
    })

    test('单击：同元素且位移小于 8px 才产生', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointerup', { clientX: 13, clientY: 10, button: 0, buttons: 0 }))

        const clicks = eventsOfForm('click')
        expect(clicks).toHaveLength(1)
        expect(forms(harness.events)).toEqual(['hover', 'press', 'release', 'click'])
        expect(clicks[0]?.pattern).toMatchObject({ key: 'left', hitKind: 'node' })
    })

    test('单击：位移达到 8px 或换了元素都不产生', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointerup', { clientX: 18, clientY: 10, button: 0, buttons: 0 }))
        expect(eventsOfForm('click')).toHaveLength(0)

        harness.container.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }))
        harness.setHit({ kind: 'node', id: 'n2' })
        harness.container.dispatchEvent(pointerEvent('pointerup', { clientX: 10, clientY: 10, button: 0, buttons: 0 }))
        expect(eventsOfForm('click')).toHaveLength(0)
    })

    test('单击：两个“未识别”命中视为同一元素，仍产生单击', () => {
        harness.setHit({ kind: 'unknown' })
        harness.container.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }))
        harness.container.dispatchEvent(pointerEvent('pointerup', { clientX: 10, clientY: 10, button: 0, buttons: 0 }))

        expect(eventsOfForm('click')).toHaveLength(1)
    })

    test('滚轮：行 ×16、页 ×100，并拦下浏览器默认', () => {
        const line = wheelEvent({ deltaY: 3, deltaMode: 1 })
        harness.container.dispatchEvent(line)
        expect(harness.events[0]?.pattern.form).toBe('wheel')
        expect(harness.events[0]?.data.pointer.wheelDelta).toBe(48)
        expect(line.defaultPrevented).toBe(true)

        harness.container.dispatchEvent(wheelEvent({ deltaY: 2, deltaMode: 2 }))
        expect(harness.events[1]?.data.pointer.wheelDelta).toBe(200)

        harness.container.dispatchEvent(wheelEvent({ deltaY: 7, deltaMode: 0 }))
        expect(harness.events[2]?.data.pointer.wheelDelta).toBe(7)
    })

    test('双击：只搬运原生事件，命中取投递时刻的值', () => {
        harness.setHit({ kind: 'edge', id: 'e1' })
        harness.container.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 5, clientY: 5 }))

        expect(eventsOfForm('double-click')[0]?.pattern).toMatchObject({
            device: 'pointer',
            key: 'left',
            form: 'double-click',
            hitKind: 'edge',
        })
    })

    test('移动：画布外一律按未识别处理，位置照常更新', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: 10 }))

        // 命中与上一份状态同为未识别，不投悬停；移动声明本身没有命中维度，观测携带真实命中
        expect(harness.events).toEqual([
            {
                pattern: { device: 'pointer', form: 'move', modifiers: '' },
                data: {
                    pointer: {
                        renderedPosition: { x: 500, y: 10 },
                        modelPosition: { x: 500, y: 10 },
                        hit: { kind: 'unknown' },
                        wheelDelta: 0,
                    },
                    key: { key: '', modifiers: '' },
                },
            },
        ])
        expect(useInputState().pointerState().position).toEqual({ x: 500, y: 10 })
    })

    test('无条件出口：每次移动在分派之后调用一次，位置取渲染坐标', () => {
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 30, clientY: 40 }))

        expect(harness.order).toEqual(['dispatch', 'move-outlet'])
        expect(harness.moves).toEqual([{ x: 30, y: 40 }])
    })

    test('无条件出口：命中变化时悬停与移动都投递完才转发', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))

        expect(harness.order).toEqual(['dispatch', 'dispatch', 'move-outlet'])
    })

    test('无条件出口：指针在画布外同样调用，坐标为容器外的值', () => {
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: -20 }))

        expect(harness.moves).toEqual([{ x: 500, y: -20 }])
    })

    test('移动监听挂在 window：事件不经容器也能采位并转发', () => {
        window.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: 500 }))

        expect(forms(harness.events)).toEqual(['move'])
        expect(useInputState().pointerState().position).toEqual({ x: 500, y: 500 })
        expect(harness.moves).toEqual([{ x: 500, y: 500 }])
    })

    test('悬停：命中变化时先投悬停，再投移动', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 11, clientY: 10 }))

        expect(forms(harness.events)).toEqual(['hover', 'move', 'move'])
        expect(harness.events[0]?.pattern).toEqual({
            device: 'pointer',
            form: 'hover',
            hitKind: 'node',
            modifiers: '',
        })
        expect(harness.events[0]?.data.pointer.hit).toEqual({ kind: 'node', id: 'n1' })
    })

    test('悬停：换成另一个元素、换成未识别都各投一条', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))

        harness.setHit({ kind: 'edge', id: 'e1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 11, clientY: 10 }))

        harness.setHit({ kind: 'unknown' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 12, clientY: 10 }))

        expect(hitKinds(eventsOfForm('hover'))).toEqual(['node', 'edge', 'unknown'])
        expect(eventsOfForm('hover')[2]?.pattern).toEqual({
            device: 'pointer',
            form: 'hover',
            hitKind: 'unknown',
            modifiers: '',
        })
        expect(eventsOfForm('hover')[2]?.data.pointer.hit).toEqual({ kind: 'unknown' })
    })

    test('同一次分派：条件侧命中种类与观测侧命中种类一致', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(
            pointerEvent('pointerdown', { clientX: 10, clientY: 10, button: 0, buttons: 1 }),
        )

        expect(harness.events.length).toBeGreaterThan(0)
        for (const dispatched of harness.events) {
            if ('hitKind' in dispatched.pattern) {
                expect(dispatched.pattern.hitKind).toBe(dispatched.data.pointer.hit.kind)
            }
        }
    })

    test('键盘：控件内不产事件', () => {
        const input = document.createElement('input')
        document.body.append(input)

        input.dispatchEvent(keyboardEvent('keydown', 'a'))

        expect(harness.events).toHaveLength(0)
        input.remove()
    })

    test('键盘：焦点进入输入框后，释放修饰键仍被记账', () => {
        window.dispatchEvent(keyboardEvent('keydown', 'Control'))
        expect(useInputState().modifierState()).toBe('ctrl')

        const input = document.createElement('input')
        document.body.append(input)
        input.dispatchEvent(keyboardEvent('keyup', 'Control'))

        expect(useInputState().modifierState()).toBe('')
        expect(eventsOfForm('release')).toHaveLength(0)
        input.remove()
    })

    test('键盘：裸 contenteditable 内不产事件，contenteditable="false" 不拦', () => {
        const editable = document.createElement('div')
        editable.setAttribute('contenteditable', '')
        const readOnly = document.createElement('div')
        readOnly.setAttribute('contenteditable', 'false')
        document.body.append(editable, readOnly)

        editable.dispatchEvent(keyboardEvent('keydown', 'a'))
        expect(harness.events).toHaveLength(0)

        readOnly.dispatchEvent(keyboardEvent('keydown', 'a'))
        expect(harness.events).toHaveLength(1)

        editable.remove()
        readOnly.remove()
    })

    test('键盘：重复按下跳过，键名归一', () => {
        window.dispatchEvent(keyboardEvent('keydown', 'a', { repeat: true }))
        expect(harness.events).toHaveLength(0)

        window.dispatchEvent(keyboardEvent('keydown', 'a'))
        window.dispatchEvent(keyboardEvent('keydown', ' '))
        window.dispatchEvent(keyboardEvent('keydown', 'Esc'))
        window.dispatchEvent(keyboardEvent('keydown', 'Control'))

        expect(keys(harness.events)).toEqual(['a', 'space', 'escape', 'ctrl'])
        expect(harness.events[3]?.pattern).toMatchObject({ form: 'press', modifiers: '' })
    })

    test('键盘：修饰键自身按下时清掉自己那一位', () => {
        window.dispatchEvent(keyboardEvent('keydown', 'Shift'))
        window.dispatchEvent(keyboardEvent('keydown', 'a'))
        window.dispatchEvent(keyboardEvent('keyup', 'Shift'))

        expect(harness.events.map((dispatched) => dispatched.pattern.modifiers)).toEqual(['', 'shift', ''])
    })

    test('键盘：只在有人接住后拦默认，Alt 单独按下无条件拦', () => {
        harness.setAccepted(false)

        const altDown = keyboardEvent('keydown', 'Alt')
        window.dispatchEvent(altDown)
        expect(altDown.defaultPrevented).toBe(true)

        const aDown = keyboardEvent('keydown', 'a')
        window.dispatchEvent(aDown)
        expect(aDown.defaultPrevented).toBe(false)
    })

    test('键盘：命中取最近一次指针位置的命中', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))
        window.dispatchEvent(keyboardEvent('keydown', 'a'))

        expect(eventsOfForm('press')[0]?.pattern).toMatchObject({ device: 'key', form: 'press', hitKind: 'node' })
    })

    test('观测：键盘事件下 key 分支含本次按键与当前修饰键', () => {
        window.dispatchEvent(keyboardEvent('keydown', 'Control'))
        window.dispatchEvent(keyboardEvent('keydown', 'a'))

        const presses = eventsOfForm('press')
        // 修饰键自身被按下时排除自己那一位；随后 a 在 ctrl 仍按住时读到当前组合
        expect(presses[0]?.data.key).toEqual({ key: 'ctrl', modifiers: '' })
        expect(presses[1]?.data.key).toEqual({ key: 'a', modifiers: 'ctrl' })
    })

    test('观测：指针事件下 key 分支为空键，修饰键为真实值', () => {
        useInputState().pressModifier('ctrl')
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))

        expect(eventsOfForm('move')[0]?.data.key).toEqual({ key: '', modifiers: 'ctrl' })
    })

    test('观测：采样区分画布内空白与画布外，insideCanvas 进入通知载荷', () => {
        const observations: InputObservation[] = []
        const unsubscribe = useInputStateNotifier().subscribe((value) => observations.push(value))

        harness.setHit({ kind: 'unknown' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))
        expect(observations[observations.length - 1]).toMatchObject({
            hit: { kind: 'unknown' },
            insideCanvas: true,
        })

        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: 10 }))
        expect(observations[observations.length - 1]).toMatchObject({
            hit: { kind: 'unknown' },
            insideCanvas: false,
        })

        unsubscribe()
    })

    test('重算命中：只读当前指针位置，不订阅任何外部变化', () => {
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))
        expect(useInputState().pointerState().hit).toEqual({ kind: 'unknown' })

        harness.setHit({ kind: 'edge', id: 'e1' })
        harness.handle.recomputeHit()

        expect(useInputState().pointerState().hit).toEqual({ kind: 'edge', id: 'e1' })
        // 图同步后命中变了：补投一条悬停，让消费者跟上新的命中
        expect(eventsOfForm('hover')[0]?.pattern).toMatchObject({ form: 'hover', hitKind: 'edge' })
        expect(eventsOfForm('hover')[0]?.data.pointer.hit).toEqual({ kind: 'edge', id: 'e1' })
    })

    test('重算命中：从未采样时不造命中', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.handle.recomputeHit()

        expect(useInputState().pointerState().hit).toEqual({ kind: 'unknown' })
    })

    test('指针捕获入口：容器缺 API 时安全跳过，有 API 时转交', () => {
        expect(() => harness.handle.capturePointer(1)).not.toThrow()

        const capture = vi.fn()
        harness.container.setPointerCapture = capture
        harness.handle.capturePointer(7)

        expect(capture).toHaveBeenCalledWith(7)
    })

    test('中键按下与右键菜单拦默认', () => {
        const middleDown = pointerEvent('pointerdown', { button: 1, buttons: 4 })
        harness.container.dispatchEvent(middleDown)
        expect(middleDown.defaultPrevented).toBe(true)

        const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        harness.container.dispatchEvent(menu)
        expect(menu.defaultPrevented).toBe(true)
    })

    test('销毁：移除监听后不再产事件', () => {
        harness.handle.detach()
        harness.container.dispatchEvent(pointerEvent('pointerdown', { button: 0, buttons: 1 }))

        expect(harness.events).toHaveLength(0)
    })

    test('销毁：window 上的移动监听一并解除', () => {
        harness.handle.detach()
        window.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))

        expect(harness.events).toHaveLength(0)
        expect(harness.moves).toHaveLength(0)
    })

    test('销毁：释放持有的捕获并清空状态，不补投中止', () => {
        harness.container.setPointerCapture = vi.fn()
        const release = vi.fn()
        harness.container.releasePointerCapture = release

        harness.handle.capturePointer(4)
        harness.handle.detach()

        expect(release).toHaveBeenCalledWith(4)
        expect(eventsOfForm('abort')).toHaveLength(0)

        // 状态已清空：再次销毁不会重复释放
        harness.handle.detach()
        expect(release).toHaveBeenCalledTimes(1)
    })

    test('覆盖层上移动不派发移动/悬停预览，命中归为未知', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointermove', { clientX: 10, clientY: 10 }))

        const toolbar = document.createElement('div')
        const button = document.createElement('button')
        toolbar.append(button)
        document.body.append(toolbar)
        try {
            button.dispatchEvent(pointerEvent('pointermove', { clientX: 20, clientY: 20 }))

            expect(forms(harness.events)).toEqual(['hover', 'move', 'hover'])
            expect(hitKinds(eventsOfForm('hover'))).toEqual(['node', 'unknown'])
            expect(useInputState().pointerState()).toMatchObject({
                hit: { kind: 'unknown' },
                insideCanvas: false,
            })
            // 状态出口保留：平移等连续消费仍能拿到位置
            expect(harness.moves.at(-1)).toEqual({ x: 20, y: 20 })
        } finally {
            toolbar.remove()
        }
    })

    test('节点上按下后滑入覆盖层松开：不合成点击，手势仍正常收尾', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        harness.container.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }))

        const toolbar = document.createElement('button')
        document.body.append(toolbar)
        try {
            toolbar.dispatchEvent(pointerEvent('pointermove', { clientX: 12, clientY: 10, buttons: 1 }))
            toolbar.dispatchEvent(pointerEvent('pointerup', { clientX: 12, clientY: 10, button: 0, buttons: 0 }))

            expect(eventsOfForm('click')).toHaveLength(0)
            expect(keys(eventsOfForm('release'))).toEqual(['left'])

            // 手势收尾后掩码与命中都已复位，后续画布点击正常
            harness.container.dispatchEvent(
                pointerEvent('pointerdown', { clientX: 10, clientY: 10, button: 0, buttons: 1 }),
            )
            expect(keys(eventsOfForm('press'))).toEqual(['left', 'left'])
        } finally {
            toolbar.remove()
        }
    })

    test('空白处按下滑入覆盖层松开：不合成点击', () => {
        harness.container.dispatchEvent(pointerEvent('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }))

        const navCard = document.createElement('div')
        document.body.append(navCard)
        try {
            navCard.dispatchEvent(pointerEvent('pointermove', { clientX: 12, clientY: 10, buttons: 1 }))
            navCard.dispatchEvent(pointerEvent('pointerup', { clientX: 12, clientY: 10, button: 0, buttons: 0 }))

            expect(eventsOfForm('click')).toHaveLength(0)
            expect(keys(eventsOfForm('release'))).toEqual(['left'])
        } finally {
            navCard.remove()
        }
    })

    test('容器内可交互控件上的指针同样按覆盖层处理', () => {
        harness.setHit({ kind: 'node', id: 'n1' })
        const button = document.createElement('button')
        harness.container.append(button)
        try {
            button.dispatchEvent(pointerEvent('pointermove', { clientX: 20, clientY: 20 }))

            expect(eventsOfForm('move')).toHaveLength(0)
            expect(useInputState().pointerState()).toMatchObject({
                hit: { kind: 'unknown' },
                insideCanvas: false,
            })
        } finally {
            button.remove()
        }
    })

    test('模态对话框内/打开期间键盘事件不派发给画布，关闭后快捷键恢复', () => {
        const dialog = document.createElement('div')
        dialog.setAttribute('role', 'dialog')
        dialog.setAttribute('aria-modal', 'true')
        dialog.setAttribute('tabindex', '-1')
        document.body.append(dialog)

        try {
            const escape = keyboardEvent('keydown', 'Escape')
            dialog.dispatchEvent(escape)
            expect(harness.events).toHaveLength(0)
            expect(escape.defaultPrevented).toBe(false)

            dialog.dispatchEvent(keyboardEvent('keydown', 'z', { ctrlKey: true }))
            dialog.dispatchEvent(keyboardEvent('keydown', 'd'))
            // 焦点逃出对话框时，只要模态仍打开也暂停画布快捷键
            window.dispatchEvent(keyboardEvent('keydown', 'e'))
            expect(harness.events).toHaveLength(0)

            dialog.remove()
            window.dispatchEvent(keyboardEvent('keydown', 'd'))
            expect(keys(eventsOfForm('press'))).toEqual(['d'])
        } finally {
            dialog.remove()
        }
    })

    test('模态打开时释放修饰键仍被记账，但不派发键盘事件', () => {
        window.dispatchEvent(keyboardEvent('keydown', 'Control'))
        expect(useInputState().modifierState()).toBe('ctrl')

        const dialog = document.createElement('div')
        dialog.setAttribute('role', 'dialog')
        document.body.append(dialog)
        try {
            dialog.dispatchEvent(keyboardEvent('keyup', 'Control'))
            expect(useInputState().modifierState()).toBe('')
            expect(eventsOfForm('release')).toHaveLength(0)
        } finally {
            dialog.remove()
        }
    })
})
