/**
 * 渲染硬件检测的单元测试：独显判定、移动端判定与 WebGL 不可用时的保守处理。
 *
 * @remarks
 * jsdom 没有 WebGL，`detectRenderHardware` 只验证「不可用时安全返回」；
 * 判定逻辑单独测纯函数，不依赖图形上下文。
 */

import { detectRenderHardware, isDiscreteRenderer, isMobileDevice } from './render_hardware'

test('isDiscreteRenderer：NVIDIA 与 AMD 独显视为独立显卡', () => {
    expect(isDiscreteRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Laptop GPU (0x00002D59) Direct3D11)')).toBe(true)
    expect(isDiscreteRenderer('ANGLE (AMD, AMD Radeon RX 7900 XTX Direct3D11)')).toBe(true)
    expect(isDiscreteRenderer('ANGLE (AMD, AMD Radeon PRO W6800 Direct3D11)')).toBe(true)
})

test('isDiscreteRenderer：AMD APU、Intel 与软件渲染按非独显处理', () => {
    expect(isDiscreteRenderer('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)')).toBe(false)
    expect(isDiscreteRenderer('ANGLE (AMD, AMD Radeon 780M Graphics Direct3D11)')).toBe(false)
    expect(isDiscreteRenderer('ANGLE (AMD, AMD Radeon Vega 8 Graphics Direct3D11)')).toBe(false)
    expect(isDiscreteRenderer('ANGLE (Intel, Intel(R) Graphics (0x00007D67) Direct3D11 vs_5_0 ps_5_0)')).toBe(false)
    expect(isDiscreteRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))')).toBe(false)
    expect(isDiscreteRenderer('Microsoft Basic Render Driver')).toBe(false)
    expect(isDiscreteRenderer('')).toBe(false)
    expect(isDiscreteRenderer('Some Unknown Adapter')).toBe(false)
})

test('isMobileDevice：识别常见移动端 UA', () => {
    expect(isMobileDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36')).toBe(true)
    expect(isMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15')).toBe(true)
    expect(isMobileDevice('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15')).toBe(true)
})

test('isMobileDevice：桌面端 UA 不误报', () => {
    expect(
        isMobileDevice(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
        ),
    ).toBe(false)
})

test('detectRenderHardware：WebGL 不可用时安全返回，桌面端按非独显提示', () => {
    expect(detectRenderHardware()).toEqual({ renderer: '', shouldWarn: true })
})
