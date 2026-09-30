/**
 * 测试全局初始化：把 fake-indexeddb 注入全局。
 *
 * @remarks
 * jsdom 不实现 IndexedDB；不注入的话，介质测试只能跑到 unavailable 分支。
 * fake-indexeddb/auto 会同时铺开 indexedDB / IDBKeyRange / IDBDatabase 等构造器。
 */

import 'fake-indexeddb/auto'
