/**
 * The pure layers reach no platform (`.oxlintrc.json`, docs/client-architecture.md): the
 * workspace's own lint configuration, run over a file placed as one of `packages/core/src`,
 * refuses time, randomness, storage, the network and timers taken from the platform, and lets a
 * comment, a string, a parameter or a local of the same name be. A check is trusted only once it
 * has been seen to catch what it is for.
 */
import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '../../..')

const PLACED = `// document.title in a comment is not the page, nor 'window.open' in a string.
export const words = 'window.open and Date.now()'
export function local(document: { title: string }): string {
  const window = { name: 'local' }
  return document.title + window.name
}
export const now = (): number => Date.now()
export const roll = (): number => Math.random()
export const store = (): string | null => localStorage.getItem('x')
export const socket = (): WebSocket => new WebSocket('ws://x')
export const late = (): unknown => setTimeout(() => undefined, 1)
export const page = (): unknown => globalThis.location
`

/** The lint's findings over `text` placed as `packages/core/src/placed.ts`: `line:rule` each. */
function findings(text: string): string[] {
  const root = mkdtempSync(join(tmpdir(), 'pure-globals-'))
  try {
    mkdirSync(join(root, 'packages/core/src'), { recursive: true })
    writeFileSync(join(root, 'packages/core/src/placed.ts'), text)
    writeFileSync(join(root, '.oxlintrc.json'), readFileSync(join(ROOT, '.oxlintrc.json')))
    const ran = Bun.spawnSync([join(ROOT, 'node_modules/.bin/oxlint'), '--format', 'unix', '.'], {
      cwd: root,
    })
    const out = new TextDecoder().decode(ran.stdout)
    return out
      .split('\n')
      .map((line) => line.match(/placed\.ts:(\d+):\d+: .*\b(no-restricted-[a-z]+)/))
      .filter((match): match is RegExpMatchArray => match !== null)
      .map((match) => `${match[1]}:${match[2]}`)
      .toSorted((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('the platform taken in a pure layer is refused, and only the platform', () => {
  expect(findings(PLACED)).toEqual([
    '7:no-restricted-properties',
    '8:no-restricted-properties',
    '9:no-restricted-globals',
    '10:no-restricted-globals',
    '11:no-restricted-globals',
    '12:no-restricted-properties',
  ])
})

test('a comment, a string, a parameter or a local of the same name is not the platform', () => {
  const clean = PLACED.split('\n').slice(0, 6).join('\n') + '\n'
  expect(findings(clean)).toEqual([])
})
