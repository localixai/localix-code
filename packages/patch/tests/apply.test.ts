/**
 * A patch applied to a file longer than an engine takes arguments in one call: V8 (Chrome, VS Code)
 * stops between 120,000 and 130,000, the engine these tests run in at about a million, so the file
 * here is past both. The untouched lines before the change come out as they went in.
 */
import { expect, test } from 'bun:test'

import { applyForward, applyReverse } from '../src/apply.ts'
import { parsePatch } from '../src/parse.ts'

const LINES = 1_500_000

const file = (last: string) => `${'x\n'.repeat(LINES)}${last}\n`

test('a change after a million and a half lines applies, forward and in reverse', () => {
  const [change] = parsePatch(
    [
      'diff --git a/log.txt b/log.txt',
      '--- a/log.txt',
      '+++ b/log.txt',
      `@@ -${LINES},2 +${LINES},2 @@`,
      ' x',
      '-old',
      '+new',
      '',
    ].join('\n'),
  )
  if (change === undefined) throw new Error('no file in the patch')
  // Compared outside `expect`, which would print three megabytes for a difference.
  expect(applyForward(file('old'), change) === file('new')).toBe(true)
  expect(applyReverse(file('new'), change) === file('old')).toBe(true)
})
