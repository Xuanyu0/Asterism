/**
 * persistence/storage_boundary.test.ts
 *
 * 功能：
 *     介质边界断言：`localStorage` 代码字面量只允许出现在 `medium/local_storage.ts`，
 *     `indexedDB` 代码字面量只允许出现在 `medium/indexed_db.ts`。
 *     递归扫描 src/ 下全部 .ts / .vue，剥注释后检索，命中集合必须恰为各自的唯一宿主文件。
 *
 * 规则：
 *     1. 剥注释顺序：先块注释（含跨行与 JSDoc），再行注释——注释里提及不算命中。
 *     2. 源码根相对本测试文件解析，不硬编码绝对路径。
 *     3. 检索词由片段拼接，避免本文件自身（也在扫描范围内）命中而无法自证。
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 拼接构造检索词：本文件也在扫描范围内，直接写字面量会让它命中自己
const STORAGE_GLOBAL = 'local' + 'Storage'
const INDEXED_DB_GLOBAL = 'indexed' + 'DB'

// 相对本文件定位源码根：dirname 为 persistence/，再上浮一级到 frontend/src/
const SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const ALLOWED_STORAGE_FILE = 'persistence/medium/local_storage.ts'
const ALLOWED_INDEXED_DB_FILE = 'persistence/medium/indexed_db.ts'

describe('介质边界', () => {
    test(`${STORAGE_GLOBAL} 代码字面量仅存在于 medium/`, () => {
        expect(offendersFor(STORAGE_GLOBAL)).toEqual([ALLOWED_STORAGE_FILE])
    })

    test(`${INDEXED_DB_GLOBAL} 代码字面量仅存在于 medium/`, () => {
        expect(offendersFor(INDEXED_DB_GLOBAL)).toEqual([ALLOWED_INDEXED_DB_FILE])
    })
})

/** 扫描 src/ 下全部源码，返回剥注释后命中检索词的文件相对路径（升序）。 */
function offendersFor(term: string): string[] {
    return listSourceFiles(SRC_DIR)
        .filter((file) => stripComments(readFileSync(file, 'utf8')).includes(term))
        .map((file) => relative(SRC_DIR, file))
        .sort()
}

function listSourceFiles(dir: string): string[] {
    const files: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules') continue

        const fullPath = join(dir, entry.name)
        if (entry.isDirectory()) {
            files.push(...listSourceFiles(fullPath))
        } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.vue')) {
            files.push(fullPath)
        }
    }
    return files
}

function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}
