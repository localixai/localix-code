/**
 * The editor's problems as they are now: when they are current after a change, whether the editor
 * holds what the disk does, TypeScript's own answers read and put in the place of its old words,
 * and what an answer says of the files it looked at.
 */
import { describe, expect, test } from 'bun:test'

import { sameText, waitLeft } from '../src/context/fresh-parts.ts'
import { foundIn } from '../src/context/typescript-found.ts'
import { renamedText, stillNamed } from '../src/mcp/editor-tool-parts.ts'
import { notes, withAnswers } from '../src/mcp/problem-parts.ts'

const NEVER = -Infinity
const bytes = (text: string) => new TextEncoder().encode(text)

describe('when problems are current', () => {
  test('at once when nothing changed lately', () => {
    expect(waitLeft({ changed: NEVER, spoke: NEVER }, 0)).toBe(0)
    expect(waitLeft({ changed: 1000, spoke: 2500 }, 60_000)).toBe(0)
  })
  test('once a server spoke after the change and was quiet, no sooner than it looks at one', () => {
    // A linter spoke 100 ms after the change: the type checker has not looked yet.
    expect(waitLeft({ changed: 1000, spoke: 1100 }, 1100)).toBe(1100)
    expect(waitLeft({ changed: 1000, spoke: 2600 }, 2700)).toBe(200)
    expect(waitLeft({ changed: 1000, spoke: 2600 }, 2900)).toBe(0)
  })
  test('one that says nothing is waited for longer, unless it was asked outright', () => {
    expect(waitLeft({ changed: 1000, spoke: 900 }, 1000)).toBe(3000)
    expect(waitLeft({ changed: 1000, spoke: 900 }, 1000, true)).toBe(1200)
  })
})

describe('whether the editor holds what the disk does', () => {
  test('ends of lines and a mark of order aside', () => {
    expect(sameText('a\nb', bytes('\uFEFFa\r\nb'))).toBe(true)
    expect(sameText('a\nb', bytes('a\nc'))).toBe(false)
  })
  test('another encoding cannot be told, and is not waited for', () => {
    expect(sameText('caf\u00e9', new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe(true)
  })
})

const start = { line: 4, offset: 7 }

/** A problem on the first line of `path`. */
const problem = (path: string, source: string, message: string) => ({
  path,
  line: 1,
  column: 1,
  severity: 'error' as const,
  message,
  source,
})

describe("TypeScript's own answer", () => {
  test('is read whole, with what it may leave out', () => {
    const body = [
      { start, text: 'No overload', code: 2769, category: 'error' },
      { start, text: 'x' },
    ]
    expect(foundIn({ success: true, body })).toEqual([
      { line: 4, column: 7, message: 'No overload', code: 2769, category: 'error' },
      { line: 4, column: 7, message: 'x', code: 0, category: 'error' },
    ])
    expect(foundIn({ body: [] })).toEqual([])
  })
  test('anything else is none', () => {
    expect(foundIn(undefined)).toBeNull()
    expect(foundIn({ body: [{ text: 'no place' }] })).toBeNull()
  })

  test('takes the place of its old words on that file, and of no one else’s', () => {
    const heard = [
      problem('a.ts', 'ts 2322', 'old'),
      problem('a.ts', 'eslint no-var', 'lint'),
      problem('b.ts', 'ts 2322', 'other file'),
    ]
    const asked = new Map([['a.ts', [problem('a.ts', 'ts 2304', 'new')]]])
    expect(withAnswers(heard, asked).map((one) => one.message)).toEqual([
      'lint',
      'other file',
      'new',
    ])
    expect(withAnswers(heard, new Map([['a.ts', []]])).map((one) => one.message)).toEqual([
      'lint',
      'other file',
    ])
  })
})

describe('what an answer adds', () => {
  const looked = { files: ['src/a.ts'], users: [], more: false, unsaved: [], whole: false }

  test('the files it looked at now, when it was asked of all', () => {
    expect(notes({ ...looked, files: ['src/a.ts', 'src/b.ts'], whole: true })).toEqual([
      '(looked at now: src/a.ts, src/b.ts; any other file as the editor last heard of it)',
    ])
    expect(notes(looked)).toEqual([])
  })
  test('those that use what changed, and that there are more of them than were looked at', () => {
    const used = { ...looked, users: ['src/cart.ts', 'src/report.ts'] }
    expect(notes(used)).toEqual([
      '(looked at now: src/a.ts; and what uses it: src/cart.ts, src/report.ts)',
    ])
    expect(notes({ ...used, more: true })[0]).toContain('more files use it')
  })
  test('that a file is as the person typed it, not as it is on disk', () => {
    expect(notes({ ...looked, unsaved: ['src/a.ts'] })[0]).toContain('not saved')
  })
  test('what a rename wrote, a file a line, and where the old name is still said', () => {
    const files = [
      { path: 'src/price.ts', places: 1 },
      { path: 'src/cart.ts', places: 3 },
    ]
    const names = { from: 'priceOf', to: 'costOf' }
    expect(renamedText(names, files, [])).toBe(
      'Renamed priceOf to costOf: 4 places in 2 files, saved.\nsrc/price.ts: 1\nsrc/cart.ts: 3',
    )
    const index = "import x from 'x'\nexport { costOf as priceOf }\n// priceOfAll is another\n"
    const still = stillNamed('src/index.ts', index, 'priceOf')
    expect(renamedText(names, files, still).split('\n').slice(3)).toEqual([
      "They still say priceOf (an export's old name, a comment, a text), left as it was:",
      'src/index.ts:2:20  export { costOf as priceOf }',
    ])
  })
})
