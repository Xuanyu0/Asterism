/**
 * 测试全局初始化：补齐 jsdom 缺失的浏览器 API。
 *
 * @remarks
 * jsdom 不实现 IndexedDB；不注入的话，介质测试只能跑到 unavailable 分支。
 * fake-indexeddb/auto 会同时铺开 indexedDB / IDBKeyRange / IDBDatabase 等构造器。
 *
 * jsdom 26 亦未实现 Blob.prototype.text；缺失时以 FileReader 补上，
 * 使生产代码可径直 await file.text()，无需为测试环境保留回退分支。
 */

import 'fake-indexeddb/auto'

if (typeof Blob.prototype.text !== 'function') {
    Blob.prototype.text = function text(this: Blob): Promise<string> {
        return new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as string)
            reader.onerror = () => reject(reader.error)
            reader.readAsText(this)
        })
    }
}
