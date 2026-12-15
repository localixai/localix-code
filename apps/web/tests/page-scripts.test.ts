/**
 * The Mac page's own scripts as the shell calls them (`scripts.rs`, TERM-136): find in page with
 * its ask, and the pick with its ask and the evidence function handed in. Each call is one
 * expression the page's web view runs; one that does not parse is never run, so the pick would
 * end at once with nothing picked. Parsed here, not run: the page is the twin's to show.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const SCRIPTS = new URL('../src-tauri/src/platform/macos/pages/scripts/', import.meta.url)
const read = (name: string): string => readFileSync(new URL(name, SCRIPTS), 'utf8')

const parser = new Bun.Transpiler({ loader: 'js' })

/** Whether `code` parses as a script, without running it; else what the parser said. */
function parses(code: string): true | string {
  try {
    parser.transformSync(code)
    return true
  } catch (error) {
    return String(error)
  }
}

describe("the page's scripts, as the shell calls them", () => {
  test('the pick, its evidence handed in, parses', () => {
    expect(parses(`${read('pick.js')}(7, ${read('evidence.js')})`)).toBe(true)
  })

  test('find in page parses', () => {
    expect(parses(`${read('find.js')}(${JSON.stringify({ type: 'close' })})`)).toBe(true)
  })
})
