/**
 * "Starting the chat…" and a failed start's reason stand over the composer in its column, their
 * text on the line the composer's text starts at, however wide the chat is.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const STYLES = join(import.meta.dir, '..', 'src', 'styles')
const rule = (sheet: string, selector: string) => {
  const css = readFileSync(join(STYLES, sheet), 'utf8')
  const at = css.indexOf(`\n${selector} {`)
  expect(at).toBeGreaterThan(-1)
  return css.slice(at, css.indexOf('}', at))
}

test('the launch note keeps to the composer column', () => {
  const dock = rule('dock.css', '.lx-dock')
  const note = rule('history.css', '.lx-launch-note')
  const width = /max-width:\s*([^;]+);/.exec(dock)?.[1]
  expect(width).toBeDefined()
  expect(note).toContain(`max-width: ${width};`)
  expect(note).toContain('margin: 0 auto;')
})

test("the launch note's text starts where the composer's does", () => {
  const note = rule('history.css', '.lx-launch-note')
  expect(note).toMatch(
    /padding:\s*0 calc\(var\(--lx-gutter\) - 4px \+ 1px \+ var\(--lx-space-4\)\) var\(--lx-space-2\);/,
  )
})
