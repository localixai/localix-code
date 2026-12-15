/**
 * A wait in the page for text (wait.ts), in the probe's stand-in page: it answers once the text
 * shows, at once when it is there, and says it did not within its bound.
 */
import { expect, test } from 'bun:test'

import { page, settled } from '../support/fake-page.ts'

const write = (text: string) =>
  `document.body.appendChild(document.createElement('p')).appendChild(document.createTextNode(${JSON.stringify(text)}))`

test('text already shown answers at once', async () => {
  const p = page()
  p.run(write('Saved'))
  const { id } = p.call('wait', { text: 'Saved', most: 1000 })
  await settled()
  expect(p.posted().map(({ message }) => message)).toEqual([
    { ok: { shown: true, ms: 0 }, id, word: 'w1' },
  ])
})

test('text that comes later is waited for', async () => {
  const p = page()
  p.call('wait', { text: 'Welcome', most: 2000 })
  await settled()
  expect(p.posted()).toEqual([])
  p.run(write('Welcome back'))
  await new Promise((resolve) => setTimeout(resolve, 250))
  const [reply] = p.posted()
  expect(reply?.message.ok).toMatchObject({ shown: true })
})

test('text that never shows ends at the bound', async () => {
  const p = page()
  p.call('wait', { text: 'Never', most: 100 })
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(p.posted().map(({ message }) => message.ok)).toEqual([{ shown: false, ms: 100 }])
})

test('a wait with no text is refused', async () => {
  const p = page()
  p.call('wait', { most: 100 })
  await settled()
  expect(p.posted().map(({ message }) => message.err)).toEqual([
    'a wait needs the text it waits for',
  ])
})
