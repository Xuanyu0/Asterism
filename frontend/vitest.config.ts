import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import svgLoader from 'vite-svg-loader'

export default defineConfig({
    plugins: [vue(), svgLoader()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
            '@my-project/graph-engine': fileURLToPath(new URL('../packages/graph-engine/src', import.meta.url)),
            '@my-project/label-renderer': fileURLToPath(new URL('../packages/label-renderer/src', import.meta.url)),
        },
    },
    test: {
        globals: true,
        include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
        environment: 'jsdom',
        setupFiles: ['tests/setup.ts'],
    },
})
