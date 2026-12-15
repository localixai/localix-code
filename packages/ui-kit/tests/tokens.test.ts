/**
 * S23 for the kit: `styles/tokens.css` is the one sheet that names a colour, and it names no
 * host's theme (a host puts its own over it in a sheet that follows). Every other sheet and
 * component of the kit draws with `--lx-*` tokens alone.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dir, '..', 'src')
const TOKENS = join('styles', 'tokens.css')
const COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? files(path) : [path]
  })
}

/** Lines of `path` that match `pattern`, as `file:line`. */
function lines(path: string, pattern: RegExp): string[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) => (pattern.test(line) ? [`${relative(SRC, path)}:${index + 1}`] : []))
}

test('no colour literal outside the tokens sheet', () => {
  const found = files(SRC)
    .filter((path) => relative(SRC, path) !== TOKENS)
    .flatMap((path) => lines(path, COLOUR))
  expect(found).toEqual([])
})

test("the kit's sheets name no host's theme", () => {
  const found = files(SRC)
    .filter((path) => path.endsWith('.css'))
    .flatMap((path) => lines(path, /--vscode-|var\(--(?:ground|ink|ov-\d|line)\b/))
  expect(found).toEqual([])
})
