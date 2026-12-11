/**
 * buildGraphDataSizeStyles 的单元测试：形状与 GraphData 的 mapper 输出一致。
 */

import { createGoldenTestGraphV2 } from '@/dev/test_case_factory'
import { buildGraphDataSizeStyles } from './size_styles'

test('节点目标包含宽高与字号，边目标包含线宽', async () => {
    const golden = await createGoldenTestGraphV2()
    const styles = buildGraphDataSizeStyles(golden)

    for (const node of golden.nodes) {
        const target = styles.get(node.id)
        expect(target).toBeDefined()
        expect(target!.width).toBeGreaterThan(0)
        expect(target!.height).toBe(target!.width)
        expect(target!['font-size']).toBeGreaterThan(0)
    }

    for (const edge of golden.edges) {
        const target = styles.get(edge.id)
        expect(target).toBeDefined()
        expect(target!.width).toBeGreaterThan(0)
    }
})
