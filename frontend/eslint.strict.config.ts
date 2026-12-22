import { vueTsConfigs } from '@vue/eslint-config-typescript'

import { createConfig } from './eslint.config'

const baseConfig = createConfig(
    vueTsConfigs.recommendedTypeCheckedOnly.asExtendedWith({
        files: ['src/**/*.{ts,vue}'],
        ignores: ['src/**/*.test.ts', 'src/dev/**', 'tests/**'],
    }),
    {
        name: 'strict/vue-strong',
        files: ['**/*.vue'],
        rules: {
            'vue/attribute-hyphenation': ['warn', 'always'],
            'vue/component-definition-name-casing': ['warn', 'PascalCase'],
            'vue/no-lone-template': 'warn',
            'vue/no-multiple-slot-args': 'warn',
            'vue/no-required-prop-with-default': 'warn',
            'vue/no-template-shadow': 'warn',
            'vue/no-v-html': 'warn',
            'vue/one-component-per-file': 'warn',
            'vue/prop-name-casing': ['warn', 'camelCase'],
            'vue/require-default-prop': 'warn',
            'vue/require-explicit-emits': 'warn',
            'vue/require-prop-types': 'warn',
            'vue/this-in-template': 'warn',
            'vue/v-on-event-hyphenation': ['warn', 'always'],
        },
    },
    {
        name: 'strict/metrics',
        files: ['src/**/*.{ts,vue}'],
        ignores: ['src/**/*.test.ts', 'src/dev/**', 'tests/**'],
        rules: {
            complexity: ['warn', 10],
            'max-depth': ['warn', 3],
            'max-lines': ['warn', { max: 500, skipBlankLines: true, skipComments: true }],
            'max-lines-per-function': ['warn', { max: 80, skipBlankLines: true, skipComments: true }],
            'max-nested-callbacks': ['warn', 3],
            'max-params': ['warn', 4],
            'max-statements': ['warn', 25],
        },
    },
)

export default [
    ...baseConfig,
    {
        name: 'strict/type-aware-tweaks',
        files: ['src/**/*.{ts,vue}'],
        ignores: ['src/**/*.test.ts', 'src/dev/**', 'tests/**'],
        rules: {
            '@typescript-eslint/no-duplicate-type-constituents': 'warn',
            '@typescript-eslint/no-unnecessary-type-assertion': 'warn',
            '@typescript-eslint/no-unused-vars': 'off',
            '@typescript-eslint/prefer-promise-reject-errors': 'warn',
            '@typescript-eslint/unbound-method': 'warn',
        },
    },
]
