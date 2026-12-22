import { globalIgnores } from 'eslint/config'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import pluginOxlint from 'eslint-plugin-oxlint'
import skipFormatting from 'eslint-config-prettier/flat'

// To allow more languages other than `ts` in `.vue` files, uncomment the following lines:
// import { configureVueProject } from '@vue/eslint-config-typescript'
// configureVueProject({ scriptLangs: ['ts', 'tsx'] })
// More info at https://github.com/vuejs/eslint-config-typescript/#advanced-setup

const PERSISTENCE_IMPORT_PATTERNS = [
    {
        group: ['**/persistence/categories/*', '**/persistence/medium/*', '**/persistence/coordination/*'],
        message: '持久化数据只经 @/persistence 入口读写，不得直连 categories/、medium/、coordination/',
    },
]

const CYTOSCAPE_IMPORT_PATTERNS = [
    {
        regex: '^(cytoscape|cytoscape-popper|cytoscape-canvas)(/.*)?$',
        message: 'cytoscape 系列库只允许在 src/cytoscape/ 内导入',
    },
]

const GRAPH_UTILS_IMPORT_PATTERNS = [
    {
        group: [
            '@/persistence',
            '@/persistence/*',
            '**/persistence/**',
            '@/graph/utils/graph_registry',
            './graph_registry',
            './graph_registry.ts',
            '**/graph_registry',
            '**/graph_registry.ts',
        ],
        message: 'graph/utils 不得读取持久化或注册表，数据一律以参数传入',
    },
]

type VueTsConfigInput = Parameters<typeof defineConfigWithVueTs>[number]

export function createConfig(...extraConfigs: VueTsConfigInput[]) {
    return defineConfigWithVueTs(
        {
            name: 'app/files-to-lint',
            files: ['**/*.{vue,ts,mts,tsx}'],
        },

        globalIgnores(['**/dist/**', '**/dist-ssr/**', '**/coverage/**', 'debug-harness/**']),

        ...pluginVue.configs['flat/essential'],
        vueTsConfigs.recommended,

        ...pluginOxlint.buildFromOxlintConfigFile('.oxlintrc.json'),

        // 单词组件名豁免：这些名称不与原生 HTML 标签冲突
        {
            name: 'vue/multi-word-component-names-allowlist',
            files: ['**/*.vue'],
            rules: {
                'vue/multi-word-component-names': ['error', { ignores: ['Dock', 'Toolbar', 'Graph'] }],
            },
        },

        // Vue 模板指令使用完整形式
        {
            name: 'vue/template-longform',
            files: ['**/*.vue'],
            rules: {
                'vue/v-bind-style': ['error', 'longform'],
                'vue/v-on-style': ['error', 'longform'],
                'vue/v-slot-style': ['error', 'longform'],
            },
        },

        // Vitest 测试规范：强制使用 test() 而非 it()，并禁止从 vitest 导入
        {
            name: 'vitest/prefer-test',
            files: ['**/*.test.ts'],
            rules: {
                'no-restricted-globals': [
                    'error',
                    {
                        name: 'it',
                        message: '使用 test() 替代 it()',
                    },
                    {
                        name: 'xit',
                        message: '使用 test.skip() 替代 xit()',
                    },
                    {
                        name: 'fit',
                        message: '使用 test.only() 替代 fit()',
                    },
                ],
                'no-restricted-imports': [
                    'error',
                    {
                        paths: [
                            {
                                name: 'vitest',
                                message: 'vitest 全局函数已启用，禁止导入 vitest',
                            },
                        ],
                    },
                ],
            },
        },

        // 图数据与类型约束：统一使用 GraphRegistry 类型名
        {
            name: 'types/graph-registry',
            files: ['src/**/*.{ts,vue}'],
            rules: {
                '@typescript-eslint/no-restricted-types': [
                    'error',
                    {
                        types: {
                            'Map<GraphId, GraphData>': {
                                message: '统一以 GraphRegistry 类型名使用',
                            },
                        },
                    },
                ],
            },
        },

        // 目录 import 边界：测试豁免保持既有 persistence 口径
        {
            name: 'imports/boundaries',
            files: ['src/**/*.{ts,vue}'],
            ignores: ['src/**/*.test.ts', 'tests/**', 'src/cytoscape/**', 'src/graph/utils/**'],
            rules: {
                'no-restricted-imports': [
                    'error',
                    {
                        patterns: [...PERSISTENCE_IMPORT_PATTERNS, ...CYTOSCAPE_IMPORT_PATTERNS],
                    },
                ],
            },
        },
        {
            name: 'imports/boundaries-cytoscape',
            files: ['src/cytoscape/**/*.{ts,vue}'],
            ignores: ['**/*.test.ts'],
            rules: {
                'no-restricted-imports': [
                    'error',
                    {
                        patterns: PERSISTENCE_IMPORT_PATTERNS,
                    },
                ],
            },
        },
        {
            name: 'imports/boundaries-graph-utils',
            files: ['src/graph/utils/**/*.{ts,vue}'],
            ignores: ['**/*.test.ts'],
            rules: {
                'no-restricted-imports': [
                    'error',
                    {
                        patterns: [
                            ...PERSISTENCE_IMPORT_PATTERNS,
                            ...CYTOSCAPE_IMPORT_PATTERNS,
                            ...GRAPH_UTILS_IMPORT_PATTERNS,
                        ],
                    },
                ],
            },
        },

        skipFormatting,

        ...extraConfigs,
    )
}

export default createConfig()
