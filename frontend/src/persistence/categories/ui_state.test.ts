/**
 * categories/ui_state.test.ts
 *
 * 功能：
 *     界面偏好类别（单键 `ui-state`）的单元测试。
 *     覆盖默认值、往返与损坏记录的回退。
 *
 * 规则：
 *     隔离经 medium.resetMediumForTests；损坏记录经 medium.writeString 注入，绕过类别序列化。
 */

import { loadRenderHintDismissed, saveRenderHintDismissed } from '@/persistence'
import * as medium from '@/persistence/medium/local_storage'

describe('ui_state 单键界面偏好', () => {
    beforeEach(() => {
        medium.resetMediumForTests()
    })

    afterAll(() => {
        medium.resetMediumForTests()
    })

    test('从未保存时读取为 false', () => {
        expect(loadRenderHintDismissed()).toBe(false)
    })

    test('saveRenderHintDismissed → loadRenderHintDismissed 往返', () => {
        saveRenderHintDismissed(true)
        expect(loadRenderHintDismissed()).toBe(true)

        saveRenderHintDismissed(false)
        expect(loadRenderHintDismissed()).toBe(false)
    })

    test('记录损坏时回退为 false', () => {
        medium.writeString('ui-state', '{not json')

        expect(loadRenderHintDismissed()).toBe(false)
    })
})
