import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_SCOPE = [
    'src/input',
    'src/cytoscape',
    'src/feature-tools',
    'src/graph',
    'src/persistence',
    'src/ui',
    'src/composables',
]

const KNIP_GROUPS = [
    ['files', 'Unused files'],
    ['exports', 'Unused exports'],
    ['types', 'Unused exported types'],
    ['dependencies', 'Unused dependencies'],
    ['devDependencies', 'Unused devDependencies'],
]

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)

if (args.includes('--help') || args.includes('-h')) {
    console.log('用法：pnpm --filter frontend lint:strict -- [路径...]')
    console.log('校验范围同时作用于 oxlint、eslint、jscpd 与 knip 报告。')
    process.exit(0)
}

const scope = args.length > 0 ? args : DEFAULT_SCOPE
const ignoreArgs = ['--ignore-pattern', '**/*.test.ts']

let lintFailed = false

runLintCommand('oxlint', ['-c', '.oxlintrc.strict.json', ...ignoreArgs, ...scope])
runLintCommand('eslint', [...ignoreArgs, '--config', 'eslint.strict.config.ts', ...scope])
runJscpdReport(scope)
runKnipReport(scope)

process.exit(lintFailed ? 1 : 0)

function runLintCommand(command, commandArgs) {
    console.log(`\n===== ${command} =====`)
    const result = spawnSync(command, commandArgs, { cwd: rootDir, stdio: 'inherit' })
    if (result.status !== 0) lintFailed = true
}

function runJscpdReport(scopePaths) {
    console.log('\n===== jscpd =====')
    const result = spawnSync(
        'jscpd',
        ['--reporters', 'console', '--ignore', '**/*.test.ts,**/AGENTS.md', ...scopePaths],
        { cwd: rootDir, stdio: 'inherit' },
    )
    if (result.error?.code === 'ENOENT') console.log('未找到 jscpd，跳过')
}

function runKnipReport(scopePaths) {
    console.log('\n===== knip =====')
    const result = spawnSync(
        'knip',
        [
            '--reporter',
            'json',
            '--include',
            'files,exports,types,dependencies',
            '--no-progress',
            '--no-exit-code',
            '--no-config-hints',
        ],
        { cwd: rootDir, encoding: 'utf8' },
    )

    if (result.error?.code === 'ENOENT') {
        console.log('未找到 knip，跳过')
        return
    }

    let data
    try {
        data = JSON.parse(result.stdout)
    } catch {
        if (result.stderr) console.error(result.stderr.trim())
        if (result.stdout) console.log(result.stdout)
        return
    }

    const scopeEntries = scopePaths.map((item) => toRepoPath(item))
    const inScope = (file) => {
        const normalized = toPosix(file)
        return scopeEntries.some((entry) => entry === '.' || normalized === entry || normalized.startsWith(`${entry}/`))
    }

    const grouped = new Map(KNIP_GROUPS.map(([key]) => [key, []]))
    for (const issue of data.issues ?? []) {
        if (!inScope(issue.file)) continue
        for (const [key] of KNIP_GROUPS) {
            for (const item of issue[key] ?? []) {
                grouped.get(key).push({ ...item, file: issue.file })
            }
        }
    }

    let count = 0
    for (const [key, label] of KNIP_GROUPS) {
        const items = grouped.get(key)
        if (items.length === 0) continue
        count += items.length
        console.log(`${label} (${items.length})`)
        for (const item of items) {
            const location = item.line == null ? item.file : `${item.file}:${item.line}:${item.col ?? 1}`
            console.log(`${item.name}  ${location}`)
        }
    }

    if (count === 0) console.log('No unused files, exports, types or dependencies found.')
}

function toRepoPath(item) {
    const relative = path.relative(rootDir, path.resolve(rootDir, item))
    return relative === '' ? '.' : toPosix(relative)
}

function toPosix(file) {
    return file.split(path.sep).join('/')
}
