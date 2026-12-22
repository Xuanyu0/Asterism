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

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)

if (args.includes('--help') || args.includes('-h')) {
    console.log('用法：pnpm --filter frontend lint:strict -- [路径...]')
    process.exit(0)
}

const scope = args.length > 0 ? args : DEFAULT_SCOPE
const ignoreArgs = ['--ignore-pattern', '**/*.test.ts']
const commands = [
    { command: 'oxlint', args: ['-c', '.oxlintrc.strict.json', ...ignoreArgs, ...scope] },
    { command: 'eslint', args: [...ignoreArgs, '--config', 'eslint.strict.config.ts', ...scope] },
]

let failed = false
for (const { command, args: commandArgs } of commands) {
    const result = spawnSync(command, commandArgs, { cwd: rootDir, stdio: 'inherit' })
    if (result.status !== 0) failed = true
}

process.exit(failed ? 1 : 0)
