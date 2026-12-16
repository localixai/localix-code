/**
 * The fields a person types or picks in, each one component so every place draws it alike
 * (`controls/fields.tsx`): a search with its glyph, whose Escape clears what was typed before
 * anything around it hears the key; a choice, the system's own pop-up in the field's frame; and a
 * stepper, a number moved by one between its least and most.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { PickField, SearchField, Stepper } from '../src/controls/fields.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
/** What a case drew, taken down after it: a root left up is flushed by the next file's `act`. */
const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

async function draw(node: React.ReactNode): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(node))
  return host
}

/** A key pressed in a field a person is in: focused first, as a key reaches only that field. */
const key = (target: HTMLElement, name: string): void => {
  target.focus()
  const event = new page.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event as never)
  })
}

test('a search is named, shows its hint, and Escape clears what was typed and goes no further', async () => {
  const typed: string[] = []
  const heard: string[] = []
  const host = await draw(
    <SearchField query="alp" set={(next) => typed.push(next)} label="Search projects" />,
  )
  // What is around the field hears a key above the place the field is drawn in.
  document.body.addEventListener('keydown', (event) => heard.push(event.key), { once: true })
  const input = host.querySelector<HTMLInputElement>('label.lx-search > input[type="search"]')
  expect(input?.getAttribute('aria-label')).toBe('Search projects')
  expect(input?.getAttribute('placeholder')).toBe('Search projects')
  if (!input) throw new Error('no input')
  key(input, 'Escape')
  expect(typed).toEqual([''])
  expect(heard).toEqual([])
})

test('Escape in an empty search is the surrounding place’s to hear', async () => {
  const typed: string[] = []
  const heard: string[] = []
  const host = await draw(
    <SearchField query="" set={(next) => typed.push(next)} label="Search" hint="Search chats" />,
  )
  // What is around the field hears a key above the place the field is drawn in.
  document.body.addEventListener('keydown', (event) => heard.push(event.key), { once: true })
  const input = host.querySelector('input')
  expect(input?.getAttribute('placeholder')).toBe('Search chats')
  if (!input) throw new Error('no input')
  key(input, 'Escape')
  expect(typed).toEqual([])
  expect(heard).toEqual(['Escape'])
})

test('a choice is the system’s pop-up with each choice by its words', async () => {
  const set: string[] = []
  const host = await draw(
    <PickField
      label="Finished commands"
      value="30s"
      choices={[
        ['10s', 'After 10 Seconds'],
        ['30s', 'After 30 Seconds'],
      ]}
      set={(next) => set.push(next)}
    />,
  )
  const select = host.querySelector('select.lx-select')
  expect(select?.getAttribute('aria-label')).toBe('Finished commands')
  expect([...(select?.querySelectorAll('option') ?? [])].map((each) => each.textContent)).toEqual([
    'After 10 Seconds',
    'After 30 Seconds',
  ])
  expect((select as HTMLSelectElement).value).toBe('30s')
})

test('a stepper moves by one and stops at its ends', async () => {
  const set: number[] = []
  const host = await draw(
    <Stepper
      label="Terminal font size"
      value={13}
      says="13 px"
      least={13}
      most={14}
      set={(next) => set.push(next)}
    />,
  )
  const [smaller, larger] = [
    ...host.querySelectorAll('.lx-stepper > button'),
  ] as HTMLButtonElement[]
  expect(host.querySelector('.lx-stepper')?.getAttribute('aria-label')).toBe('Terminal font size')
  expect(host.querySelector('.lx-stepper > span')?.textContent).toBe('13 px')
  expect(smaller?.disabled).toBe(true)
  act(() => larger?.click())
  expect(set).toEqual([14])
})
