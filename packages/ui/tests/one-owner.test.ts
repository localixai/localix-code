/**
 * S24: a class has one owner. Its plain rule (`.lx-name {`, the class alone, at the start of a
 * line) is written once, in one stylesheet: two sheets that each draw `.lx-switch` stack their
 * sizes on each other, and the control comes out broken in both places; two rules in one sheet
 * split what the class is between two places to read. A second look of a
 * control is a new class or the owner's own variant, never a second plain rule elsewhere.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const STYLES = join(import.meta.dir, '..', 'src', 'styles')
const PLAIN = /^\.(lx-[a-z0-9-]+)\s*\{/

function sheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sheets(path)
    return path.endsWith('.css') ? [path] : []
  })
}

/** Each class whose plain rule is written more than once, with the sheet of each. */
function owners(): ReadonlyMap<string, readonly string[]> {
  const by = new Map<string, string[]>()
  for (const path of sheets(STYLES)) {
    const lines = readFileSync(path, 'utf8').split('\n')
    for (const [at, line] of lines.entries()) {
      const name = PLAIN.exec(line)?.[1]
      // The last selector of a group (`.a,` then `.b {`) is a shared rule, not the class's own.
      if (!name || (lines[at - 1] ?? '').trimEnd().endsWith(',')) continue
      by.set(name, [...(by.get(name) ?? []), relative(STYLES, path)])
    }
  }
  return new Map([...by].filter(([, files]) => files.length > 1))
}

test('every class is drawn by one rule', () => {
  const sorted: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
    [...owners()].map(([name, files]) => [name, files.toSorted()] as const),
  )
  expect(sorted).toEqual({})
})
