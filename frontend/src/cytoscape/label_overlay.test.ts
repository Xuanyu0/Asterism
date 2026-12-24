/**
 * label_overlay 的单元测试。
 *
 * @remarks
 * jsdom 无真实 canvas 渲染器，使用可控 fake cy 与 fake element 覆盖 DOM 增改删、
 * 定位、样式同步与事件解绑。
 */

import { createLabelOverlay } from './label_overlay'

import type { Core } from 'cytoscape'

interface FakeElementOptions {
    id: string
    kind: 'node' | 'edge'
    html?: string
    visible?: boolean
    x?: number
    y?: number
    styles?: Record<string, string>
    opacity?: number
}

interface FakeLabelElement {
    labelHtml: string | undefined
    shown: boolean
    nodePosition: { x: number; y: number }
    edgeMidpoint: { x: number; y: number }
    styles: Record<string, string>
    opacity: number
    id(): string
    data(name?: string): unknown
    isNode(): boolean
    visible(): boolean
    renderedPosition(): { x: number; y: number } | undefined
    renderedMidpoint(): { x: number; y: number } | undefined
    effectiveOpacity(): number
    style(name: string): string | undefined
}

function createFakeElement(options: FakeElementOptions): FakeLabelElement {
    const isNode = options.kind === 'node'
    const styles: Record<string, string> = {
        'line-height': '1.5',
        'font-family': 'sans-serif',
        'font-weight': '400',
        color: 'rgb(30, 41, 57)',
        'text-opacity': '0.75',
        ...options.styles,
    }
    if (isNode && styles['font-size'] === undefined) {
        styles['font-size'] = '14px'
    }

    const element: FakeLabelElement = {
        labelHtml: options.html,
        shown: options.visible ?? true,
        nodePosition: { x: options.x ?? 100, y: options.y ?? 200 },
        edgeMidpoint: { x: options.x ?? 100, y: options.y ?? 200 },
        styles,
        opacity: options.opacity ?? 1,
        id: () => options.id,
        data: (name?: string) => (name === 'labelHtml' ? element.labelHtml : undefined),
        isNode: () => isNode,
        visible: () => element.shown,
        renderedPosition: () => (isNode ? element.nodePosition : undefined),
        renderedMidpoint: () => (isNode ? undefined : element.edgeMidpoint),
        effectiveOpacity: () => element.opacity,
        style: (name: string) => element.styles[name],
    }
    return element
}

function createFakeCy(initialElements: FakeLabelElement[]) {
    let currentElements = initialElements
    let zoomLevel = 1
    const handlers: { events: string; handler: () => void }[] = []

    const on = vi.fn((events: string, handler: () => void) => {
        handlers.push({ events, handler })
    })
    const off = vi.fn((events: string, handler: () => void) => {
        const index = handlers.findIndex((entry) => entry.events === events && entry.handler === handler)
        if (index !== -1) {
            handlers.splice(index, 1)
        }
    })

    const cy = {
        elements: vi.fn(() => ({
            forEach(callback: (element: FakeLabelElement) => void) {
                for (const element of currentElements) {
                    callback(element)
                }
            },
        })),
        getElementById: vi.fn((id: string) => currentElements.find((element) => element.id() === id) ?? { length: 0 }),
        zoom: vi.fn(() => zoomLevel),
        forceRender: vi.fn(),
        on,
        off,
    }

    return {
        cy: cy as unknown as Core,
        on,
        off,
        forceRender: cy.forceRender,
        elements: cy.elements,
        getElementById: cy.getElementById,
        handlers,
        setElements(next: FakeLabelElement[]) {
            currentElements = next
        },
        setZoom(next: number) {
            zoomLevel = next
        },
        emit(...events: string[]) {
            for (const entry of handlers) {
                if (events.length === 0 || events.some((name) => entry.events.split(' ').includes(name))) {
                    entry.handler()
                }
            }
        },
    }
}

function findOverlayRoot(): HTMLDivElement | null {
    for (const child of document.body.children) {
        if (child instanceof HTMLDivElement && child.style.zIndex === '10') {
            return child
        }
    }
    return null
}

function findLabels(): HTMLDivElement[] {
    const root = findOverlayRoot()
    return root ? ([...root.children] as HTMLDivElement[]) : []
}

beforeEach(() => {
    document.body.replaceChildren()
})

test('纯文本元素不创建 DOM，overlay 已创建也不出现根元素', () => {
    const plain = createFakeElement({ id: 'node-plain', kind: 'node' })
    const empty = createFakeElement({ id: 'node-empty', kind: 'node', html: '' })
    const fake = createFakeCy([plain, empty])
    const overlay = createLabelOverlay(fake.cy)

    overlay.sync()
    fake.emit('render')

    expect(findOverlayRoot()).toBeNull()
    expect(document.body.children).toHaveLength(0)
    overlay.destroy()
})

test('sync 只标记待同步：render 事件前不创建标签 DOM', () => {
    const element = createFakeElement({ id: 'node-formula', kind: 'node', html: '<span class="katex">x</span>' })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)

    overlay.sync()
    expect(findOverlayRoot()).toBeNull()
    expect(document.body.children).toHaveLength(0)

    fake.emit('render')
    expect(findLabels()).toHaveLength(1)
    overlay.destroy()
})

test('公式节点创建 fixed 根层与标签 DOM，写入 HTML、样式与锚点', () => {
    const element = createFakeElement({
        id: 'node-formula',
        kind: 'node',
        html: '<span class="katex">E=mc^2</span>',
        x: 120,
        y: 80,
        styles: {
            'font-size': '20px',
            'line-height': '1.5',
            'font-family': 'Test Sans',
            'font-weight': '600',
            color: 'rgb(1, 2, 3)',
            'text-opacity': '0.5',
            'text-outline-color': 'rgb(5, 6, 7)',
            'text-outline-width': '2px',
        },
        opacity: 0.8,
    })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)

    overlay.sync()
    fake.emit('render')

    const root = findOverlayRoot()
    expect(root).not.toBeNull()
    expect(root!.style.position).toBe('fixed')
    expect(root!.style.pointerEvents).toBe('none')
    expect(root!.style.zIndex).toBe('10')

    const label = findLabels()[0]!
    expect(label.innerHTML).toBe('<span class="katex">E=mc^2</span>')
    expect(label.style.position).toBe('absolute')
    expect(label.style.whiteSpace).toBe('pre-wrap')
    expect(label.style.width).toBe('max-content')
    expect(label.style.textAlign).toBe('center')
    expect(label.style.display).toBe('block')
    expect(label.style.transform).toBe('translate(120px, 80px) translate(-50%, -50%)')
    expect(label.style.willChange).toBe('')
    expect(label.style.fontSize).toBe('20px')
    expect(label.style.lineHeight).toBe('1.5')
    expect(label.style.fontFamily).toBe('Test Sans')
    expect(label.style.fontWeight).toBe('600')
    expect(label.style.color).toBe('rgb(1, 2, 3)')
    expect(label.style.opacity).toBe(String(0.5 * 0.8))
    expect(label.style.getPropertyValue('-webkit-text-stroke-width')).toBe('2px')
    expect(label.style.getPropertyValue('-webkit-text-stroke-color')).toBe('rgb(5, 6, 7)')
    overlay.destroy()
})

test('边用 renderedMidpoint 锚定，缩放由 transform 表达且字号不变', () => {
    const edge = createFakeElement({
        id: 'edge-1',
        kind: 'edge',
        html: '<span class="katex">x</span>',
        x: 200,
        y: 150,
        styles: {
            'font-size': '18px',
            'text-outline-color': 'rgb(255, 255, 255)',
            'text-outline-width': '1px',
        },
    })
    const fake = createFakeCy([edge])
    fake.setZoom(2)
    const overlay = createLabelOverlay(fake.cy)

    overlay.sync()
    fake.emit('render')

    const label = findLabels()[0]!
    expect(label.style.transform).toBe('translate(200px, 150px) translate(-50%, -50%) scale(2)')
    expect(label.style.fontSize).toBe('18px')
    expect(label.style.getPropertyValue('-webkit-text-stroke-width')).toBe('2px')
    expect(label.style.getPropertyValue('-webkit-text-stroke-color')).toBe('rgb(255, 255, 255)')
    overlay.destroy()
})

test('同一元素 ID 复用 DOM，html 变化时只写一次', () => {
    const element = createFakeElement({ id: 'node-1', kind: 'node', html: '<span>first</span>' })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')

    const label = findLabels()[0]!
    let writes = 0
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!
    Object.defineProperty(label, 'innerHTML', {
        configurable: true,
        get: () => descriptor.get!.call(label),
        set: (value: string) => {
            writes++
            descriptor.set!.call(label, value)
        },
    })

    overlay.sync()
    fake.emit('render')
    expect(writes).toBe(0)
    expect(findLabels()[0]).toBe(label)

    element.labelHtml = '<span>second</span>'
    overlay.sync()
    fake.emit('render')
    expect(writes).toBe(1)
    expect(label.innerHTML).toBe('<span>second</span>')
    expect(findLabels()[0]).toBe(label)

    overlay.sync()
    fake.emit('render')
    expect(writes).toBe(1)
    overlay.destroy()
})

test('视口与样式事件只标脏，render 事件后按当刻 zoom 刷新', () => {
    const element = createFakeElement({ id: 'node-1', kind: 'node', html: '<span>x</span>', x: 10, y: 20 })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')

    const events = fake.on.mock.calls.map(([event]) => event).join(' ')
    for (const name of ['pan', 'zoom', 'resize', 'position', 'style', 'render']) {
        expect(events.split(' ')).toContain(name)
    }

    const label = findLabels()[0]!
    expect(label.style.transform).toBe('translate(10px, 20px) translate(-50%, -50%)')
    expect(label.style.fontSize).toBe('14px')

    element.nodePosition.x = 300
    element.nodePosition.y = 400
    element.styles['font-size'] = '18px'
    element.styles.color = 'rgb(9, 9, 9)'
    element.styles['text-opacity'] = '0.9'
    element.opacity = 0.5
    fake.setZoom(2)
    fake.emit('pan', 'zoom', 'resize', 'position', 'style')

    expect(label.style.transform).toBe('translate(10px, 20px) translate(-50%, -50%)')
    expect(label.style.fontSize).toBe('14px')
    expect(fake.forceRender).not.toHaveBeenCalled()

    fake.emit('render')

    expect(label.style.transform).toBe('translate(300px, 400px) translate(-50%, -50%) scale(2)')
    expect(label.style.fontSize).toBe('18px')
    expect(label.style.color).toBe('rgb(9, 9, 9)')
    expect(label.style.opacity).toBe(String(0.9 * 0.5))

    fake.emit('render')
    expect(label.style.transform).toBe('translate(300px, 400px) translate(-50%, -50%) scale(2)')
    overlay.destroy()
})

test('render 前的多次事件合并为一次刷新，且使用 render 当刻的 zoom', () => {
    const element = createFakeElement({ id: 'node-1', kind: 'node', html: '<span>x</span>' })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')
    fake.getElementById.mockClear()

    fake.setZoom(1.5)
    fake.emit('pan')
    fake.emit('zoom')
    fake.emit('position')
    fake.emit('style')
    fake.setZoom(2)
    fake.emit('zoom')

    expect(fake.getElementById).not.toHaveBeenCalled()
    fake.emit('render')
    expect(fake.getElementById).toHaveBeenCalledTimes(1)
    expect(findLabels()[0]!.style.transform).toBe('translate(100px, 200px) translate(-50%, -50%) scale(2)')
    overlay.destroy()
})

test('render 刷新异常被隔离：不向外抛，单个标签失败不影响其他标签', () => {
    const first = createFakeElement({ id: 'node-a', kind: 'node', html: '<span>a</span>', x: 10, y: 20 })
    const second = createFakeElement({ id: 'node-b', kind: 'node', html: '<span>b</span>', x: 20, y: 30 })
    const fake = createFakeCy([first, second])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')

    const labelA = findLabels()[0]!
    const labelB = findLabels()[1]!
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    first.nodePosition.x = 40
    second.renderedPosition = () => {
        throw new Error('boom')
    }
    fake.emit('position')

    expect(() => fake.emit('render')).not.toThrow()
    expect(errorSpy).toHaveBeenCalled()
    expect(labelA.style.transform).toContain('translate(40px, 20px)')
    expect(labelB.style.transform).toBe('translate(20px, 30px) translate(-50%, -50%)')

    errorSpy.mockRestore()
    overlay.destroy()
})

test('不可见元素隐藏 DOM，复出后恢复并刷新位置', () => {
    const element = createFakeElement({ id: 'node-1', kind: 'node', html: '<span>x</span>', x: 10, y: 20 })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')

    const label = findLabels()[0]!

    element.shown = false
    element.nodePosition.x = 50
    overlay.sync()
    fake.emit('render')
    expect(label.style.display).toBe('none')

    element.shown = true
    element.nodePosition.y = 60
    overlay.sync()
    fake.emit('render')
    expect(label.style.display).toBe('block')
    expect(label.style.transform).toBe('translate(50px, 60px) translate(-50%, -50%)')
    overlay.destroy()
})

test('元素移除与整图重建时清理标签 DOM', () => {
    const first = createFakeElement({ id: 'node-a', kind: 'node', html: '<span>a</span>' })
    const second = createFakeElement({ id: 'node-b', kind: 'node', html: '<span>b</span>' })
    const fake = createFakeCy([first, second])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')
    expect(findLabels()).toHaveLength(2)

    fake.setElements([first])
    overlay.sync()
    fake.emit('render')
    expect(findLabels()).toHaveLength(1)
    expect(findLabels()[0]!.innerHTML).toBe('<span>a</span>')

    const replacement = createFakeElement({ id: 'node-c', kind: 'node', html: '<span>c</span>' })
    fake.setElements([replacement])
    overlay.sync()
    fake.emit('render')
    expect(findLabels()).toHaveLength(1)
    expect(findLabels()[0]!.innerHTML).toBe('<span>c</span>')

    replacement.labelHtml = undefined
    overlay.sync()
    fake.emit('render')
    expect(findLabels()).toHaveLength(0)
    expect(findOverlayRoot()).toBeNull()
    overlay.destroy()
})

test('destroy 解绑事件、移除根 DOM 与全部子标签，之后 sync 无操作', () => {
    const element = createFakeElement({ id: 'node-a', kind: 'node', html: '<span>a</span>' })
    const fake = createFakeCy([element])
    const overlay = createLabelOverlay(fake.cy)
    overlay.sync()
    fake.emit('render')

    expect(findOverlayRoot()).not.toBeNull()

    overlay.destroy()

    for (const [events, handler] of fake.on.mock.calls) {
        expect(fake.off).toHaveBeenCalledWith(events, handler)
    }
    expect(fake.handlers).toHaveLength(0)
    expect(findOverlayRoot()).toBeNull()
    expect(document.body.children).toHaveLength(0)

    overlay.destroy()
    overlay.sync()
    fake.emit('render')
    expect(findOverlayRoot()).toBeNull()
    expect(fake.on).toHaveBeenCalledTimes(3)
})
