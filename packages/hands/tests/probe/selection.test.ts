/**
 * The person's selection on a page (selection.ts), in the probe's stand-in page: trimmed, cut to
 * the handle's limit, '' with none.
 */
import { expect, test } from 'bun:test'

import { page, settled } from '../support/fake-page.ts'

const selected = async (text: string | null) => {
  const p = page()
  p.run(
    `var getSelection = () => (${JSON.stringify(text)} === null ? null : { toString: () => ${JSON.stringify(text)} })`,
  )
  p.call('selection', null)
  await settled()
  return p.posted()[0]?.message.ok
}

test('the selection is read trimmed', async () => {
  expect(await selected('  Total: $42 \n')).toBe('Total: $42')
})

test('a long selection is cut to 2000 characters', async () => {
  expect(await selected('x'.repeat(2500))).toBe('x'.repeat(2000))
})

test('no selection is none', async () => {
  expect(await selected(null)).toBe('')
  expect(await selected('')).toBe('')
})
