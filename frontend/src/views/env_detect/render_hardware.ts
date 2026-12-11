/**
 * 渲染硬件检测：读取浏览器实际用来合成页面的 GPU，并判断是否需要提示。
 *
 * @remarks
 * WebGL 的 `WEBGL_debug_renderer_info` 暴露底层适配器字符串（如 `ANGLE (NVIDIA, ...)`）。
 * 判定规则：只有 NVIDIA / AMD 视为独立显卡，其余（Intel、软件渲染、未知）都按非独显处理。
 * 移动端不提示——移动设备通常没有可切换的独立显卡，提示没有可操作空间。
 * 本模块只读，不改变 GPU 分配；物理 GPU 由浏览器与操作系统的图形首选项决定。
 */

/** 一次检测的结果。 */
export interface RenderHardware {
    /** WebGL 报告的适配器字符串；不可读时为空串 */
    renderer: string
    /** 是否应在启动时提示用户 */
    shouldWarn: boolean
}

/**
 * 视为独立显卡的厂商标记。
 *
 * @remarks
 * NVIDIA 桌面端没有核显，直接匹配；AMD 只认带型号后缀的独显，
 * APU 的 `Radeon(TM) Graphics` / `Radeon Vega` / `Radeon 780M` 等不算。
 */
const DISCRETE_MARKERS = [/NVIDIA/i, /Radeon RX/i, /Radeon PRO/i, /Radeon VII/i]

/** 移动端标记：这些设备通常没有可切换的独立显卡。 */
const MOBILE_MARKERS = [/Android/i, /iPhone/i, /iPad/i, /iPod/i, /Mobile/i]

/**
 * 判断适配器字符串是否来自独立显卡。
 *
 * @param renderer - WebGL 报告的适配器字符串
 * @returns 命中 NVIDIA / AMD 标记时为 true；空串与未知厂商为 false
 */
export function isDiscreteRenderer(renderer: string): boolean {
    return DISCRETE_MARKERS.some((marker) => marker.test(renderer))
}

/**
 * 判断当前是否移动端浏览器。
 *
 * @param userAgent - 浏览器 UA 字符串
 * @returns 命中常见移动端标记时为 true
 */
export function isMobileDevice(userAgent: string): boolean {
    return MOBILE_MARKERS.some((marker) => marker.test(userAgent))
}

/**
 * 读取当前渲染硬件。
 *
 * @returns 适配器字符串与是否需要提示；WebGL 不可用时 renderer 为空串，按非独显处理
 */
export function detectRenderHardware(): RenderHardware {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl')
    const debugInfo = gl?.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | undefined

    const renderer = debugInfo && gl ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : ''

    return {
        renderer,
        shouldWarn: !isMobileDevice(navigator.userAgent) && !isDiscreteRenderer(renderer),
    }
}
