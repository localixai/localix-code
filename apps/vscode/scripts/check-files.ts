/**
 * LS-REPO-1 and LS-DOC-3: every source file holds at most 300 lines of code and opens with a
 * `/** … *\/` block saying what it is (after a `#!` line, if any). Fails naming each file. A file
 * under a workspace's `src/generated/` is exempt from the size: `check:generated` holds it.
 */
import { codeLines, repoFiles } from './files.ts'

const MAX_LINES = 300
const SOURCE = /\.(ts|tsx|cjs|mjs|js)$/
/** Generated from a contract and held by `check:generated`, not by size: one file per schema. */
const GENERATED = /^packages\/[^/]+\/src\/generated\//

const found: string[] = []
const files = repoFiles().filter((file) => SOURCE.test(file))
for (const file of files) {
  const text = await Bun.file(file).text()
  const lines = codeLines(text).length
  if (lines > MAX_LINES && !GENERATED.test(file))
    found.push(`${file}: ${lines} lines of code, over ${MAX_LINES} (LS-REPO-1)`)
  const head = text.startsWith('#!') ? text.slice(text.indexOf('\n') + 1) : text
  if (!head.startsWith('/**')) found.push(`${file}: opens without a /** header (LS-DOC-3)`)
}

if (found.length > 0) {
  console.error(`check-files:\n${found.join('\n')}`)
  process.exit(1)
}
console.log(`check-files ok: ${files.length} files, each small and saying what it is`)
