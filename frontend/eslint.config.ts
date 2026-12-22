import { globalIgnores } from 'eslint/config'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import pluginOxlint from 'eslint-plugin-oxlint'
import skipFormatting from 'eslint-config-prettier/flat'

// To allow more languages other than `ts` in `.vue` files, uncomment the following lines:
// import { configureVueProject } from '@vue/eslint-config-typescript'
// configureVueProject({ scriptLangs: ['ts', 'tsx'] })
// More info at https://github.com/vuejs/eslint-config-typescript/#advanced-setup

export default defineConfigWithVueTs(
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

    // Vitest 测试规范：强制使用 test() 而非 it()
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
        },
    },

    // persistence 入口约束：调用方不得绕过 '@' 桶入口直连子目录。
    // 测试豁免（**/*.test.ts 与 tests/**）：测试需要 resetMediumForTests 做介质隔离，
    // 该函数不在 index.ts 公开面；步骤 04 已裁决「开口子靠 lint 豁免，不改公开面」。
    {
        name: 'persistence/entry-only',
        files: ['src/**/*.{ts,vue}'],
        ignores: ['src/**/*.test.ts', 'tests/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: [
                                '**/persistence/categories/*',
                                '**/persistence/medium/*',
                                '**/persistence/coordination/*',
                            ],
                            message:
                                '持久化数据只经 @/persistence 入口读写，不得直连 categories/、medium/、coordination/',
                        },
                    ],
                },
            ],
        },
    },

    skipFormatting,
)
