/**
 * The capabilities are written twice, once per side: the names the page knows
 * (`src/host/platform/shell.ts`) and the ones each system's strategy tells it
 * (`src-tauri/src/platform/<system>.rs`, `const CAPABILITIES`). A name the page does not know is
 * dropped without a word, and one no system says is never there, so a typo on either side would
 * switch a capability off in silence. The Rust is read as text, never built.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { SHELL_CAPABILITIES } from '../src/host/platform/shell.ts'

const PLATFORM = join(import.meta.dir, '..', 'src-tauri', 'src', 'platform')

/** The systems `mod.rs` builds a strategy for, each `mod <system>;`. */
function systems(): string[] {
  const modules = readFileSync(join(PLATFORM, 'mod.rs'), 'utf8')
  return [...modules.matchAll(/^mod ([a-z_]+);$/gm)].map(([, name]) => name ?? '')
}

/** The names one system's `CAPABILITIES` lists, in its order. */
function told(system: string): string[] {
  const source = readFileSync(join(PLATFORM, `${system}.rs`), 'utf8')
  const list = /const CAPABILITIES: &'static \[&'static str\] = &\[([^\]]*)\];/.exec(source)?.[1]
  if (list === undefined) throw new Error(`${system}.rs lists no CAPABILITIES`)
  return [...list.matchAll(/"([^"]*)"/g)].map(([, name]) => name ?? '')
}

test('every system the shell builds has a strategy that tells its capabilities', () => {
  expect(systems().toSorted()).toEqual(['android', 'ios', 'linux', 'macos', 'windows'])
  for (const system of systems()) expect(told(system).length).toBeGreaterThan(0)
})

test('every name a system tells is one the page knows, each once', () => {
  const known: ReadonlySet<string> = new Set(SHELL_CAPABILITIES)
  for (const system of systems()) {
    const names = told(system)
    expect({ system, unknown: names.filter((name) => !known.has(name)) }).toEqual({
      system,
      unknown: [],
    })
    expect({ system, twice: names.length - new Set(names).size }).toEqual({ system, twice: 0 })
  }
})

test('every name the page knows is told by some system', () => {
  const said = new Set(systems().flatMap(told))
  expect(SHELL_CAPABILITIES.filter((name) => !said.has(name))).toEqual([])
})
