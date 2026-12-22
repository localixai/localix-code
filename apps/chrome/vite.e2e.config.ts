/**
 * The extension as `vite.config.ts` builds it, with the hands' bench page beside it, into
 * `dist-e2e/`: what the end-to-end run loads into a Chrome of its own. Never shipped.
 */
import { resolve } from 'node:path'
import { defineConfig, mergeConfig } from 'vite'

import product from './vite.config.ts'

const here = import.meta.dirname

export default mergeConfig(
  product,
  defineConfig({
    build: {
      outDir: resolve(here, 'dist-e2e'),
      rollupOptions: { input: { bench: resolve(here, 'tests/support/bench/bench.html') } },
    },
  }),
)
