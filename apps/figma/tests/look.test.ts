/**
 * A look set on a text that is there: only what was asked for is different after it. A word in bold
 * stays bold when the size changes, and a font or a weight asked for alone leaves each run the other.
 */
import { beforeEach, expect, test } from 'bun:test'

import { FakeText, fakeFigma, look } from './support/figma.ts'

beforeEach(() => void fakeFigma())

const paragraph = () => new FakeText(['A ', 'Inter', 'Regular'], ['bold', 'Inter', 'Bold'])

test('its size, its lines and its side are set with every font left as it was', async () => {
  const text = paragraph()
  await look(text, { size: 16, lineHeight: 24, textAlign: 'center' })
  expect(text.said()).toEqual(['A : Inter Regular', 'bold: Inter Bold'])
  expect(text).toMatchObject({
    fontSize: 16,
    lineHeight: { unit: 'PIXELS', value: 24 },
    textAlignHorizontal: 'CENTER',
  })
})

test('a font alone keeps the weight and the slant of each run', async () => {
  const text = new FakeText(
    ['A ', 'Inter', 'Regular'],
    ['b', 'Inter', 'Bold'],
    ['i', 'Inter', 'Italic'],
    ['bi', 'Inter', 'Bold Italic'],
  )
  await look(text, { font: 'Georgia' })
  expect(text.said()).toEqual([
    'A : Georgia Regular',
    'b: Georgia Bold',
    'i: Georgia Italic',
    'bi: Georgia Bold Italic',
  ])
})

test('a weight alone keeps the font and the slant of each run', async () => {
  const text = new FakeText(['A ', 'Inter', 'Italic'], ['b', 'Georgia', 'Regular'])
  await look(text, { weight: 700 })
  expect(text.said()).toEqual(['A : Inter Bold Italic', 'b: Georgia Bold'])
})

test('a slant the family has not got is upright, and a family not there is said', async () => {
  const text = new FakeText(['a', 'Inter', 'Bold Italic'])
  expect(await look(text, { font: 'Oswald' })).toBeNull()
  expect(text.said()).toEqual(['a: Oswald Bold'])
  expect(await look(text, { font: 'Nowhere' })).toBe('Nowhere is not here, Inter was used')
  expect(text.said()).toEqual(['a: Inter Bold'])
})

test('a text just made takes the font asked for before its words are put in it', async () => {
  const text = new FakeText()
  await look(text, { text: 'Hi', weight: 600, size: 20 })
  expect(text.said()).toEqual(['Hi: Inter Semi Bold'])
  const plain = new FakeText()
  await look(plain, { text: 'Hi' })
  expect(plain.said()).toEqual(['Hi: Inter Regular'])
})
