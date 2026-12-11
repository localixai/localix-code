/**
 * A terminal's find as the person uses it: what they type is the query, an empty field ends the
 * find, Return and Shift-Return step, Match Case asks again with case kept, Escape closes; the count
 * says where it stands, and the screen draws a box over each match, the current one stronger.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { TerminalFindStep, TerminalFound } from '@localix-code/contracts'
import { blankScreen } from '@localix-code/contracts'

import { TerminalScreen } from '../src/controls/terminal-screen.tsx'
import { countText, TerminalFind } from '../src/terminals/terminal-find.tsx'
import { page, typeInto } from './support/page.ts'

afterAll(async () => {
  await page.happyDOM.close()
})

const found = (at: number, total: number): TerminalFound => ({
  marks: [
    { y: 0, from: 3, to: 5 },
    { y: 2, from: 0, to: 2 },
  ],
  current: { y: 2, from: 0, to: 2 },
  at,
  total,
})

async function drawn(shown: TerminalFound | null) {
  const steps: TerminalFindStep[] = []
  let closed = 0
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => {
    createRoot(node).render(
      <TerminalFind found={shown} step={(step) => steps.push(step)} close={() => closed++} />,
    )
  })
  const input = node.querySelector('input') as unknown as HTMLInputElement
  const type = async (text: string) => {
    await act(async () => typeInto(input, text))
  }
  const key = async (name: string, shiftKey = false) => {
    await act(async () => {
      input.focus()
      input.dispatchEvent(
        new page.KeyboardEvent('keydown', {
          key: name,
          shiftKey,
          bubbles: true,
        }) as unknown as Event,
      )
    })
  }
  const press = async (label: string) => {
    const button = node.querySelector(`button[aria-label="${label}"]`) as unknown as HTMLElement
    await act(async () => button.click())
  }
  return { node, steps, closed: () => closed, type, key, press }
}

describe('the find row', () => {
  test('typing asks, Return and Shift-Return step, an empty field ends the find', async () => {
    const row = await drawn(null)
    await row.type('err')
    await row.key('Enter')
    await row.key('Enter', true)
    await row.press('Match Case')
    await row.type('')
    await row.key('Enter')
    expect(row.steps).toEqual([
      { type: 'query', text: 'err', case: false },
      { type: 'next' },
      { type: 'previous' },
      { type: 'query', text: 'err', case: true },
      { type: 'close' },
    ])
  })

  test('Escape and Close close it', async () => {
    const row = await drawn(null)
    await row.key('Escape')
    await row.press('Close')
    expect(row.closed()).toBe(2)
  })

  test('the arrows step the way they point: up to older output, down to newer', async () => {
    const row = await drawn(null)
    await row.type('err')
    await row.press('Match Above')
    await row.press('Match Below')
    expect(row.steps.slice(1)).toEqual([{ type: 'next' }, { type: 'previous' }])
  })

  test('the count says the match it is at, how many, or that there is none', async () => {
    expect(countText(found(2, 7), 'err')).toBe('2 of 7')
    expect(countText(found(0, 7), 'err')).toBe('7')
    expect(countText({ ...found(0, 0), marks: [], current: null }, 'err')).toBe('No results')
    expect(countText(found(2, 7), '')).toBe('')
    expect(countText(null, 'err')).toBe('')
    const row = await drawn(found(2, 7))
    await row.type('err')
    expect(row.node.querySelector('output')?.textContent).toBe('2 of 7')
  })
})

test('the screen draws a box over each match, the current one stronger', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => {
    createRoot(node).render(
      <TerminalScreen
        screen={{ ...blankScreen(20, 3), found: found(2, 7) }}
        label="t"
        type={null}
      />,
    )
  })
  const marks = [...node.querySelectorAll('.lx-term-mark')]
  expect(marks).toHaveLength(2)
  expect(marks.map((mark) => mark.classList.contains('lx-term-mark-current'))).toEqual([
    false,
    true,
  ])
  expect(marks[0]?.getAttribute('style')).toContain('--lx-mark-w: 3')
})
