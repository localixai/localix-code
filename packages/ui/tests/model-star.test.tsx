/**
 * A model's star is a control assistive tools see: it sits beside the row's option, never inside
 * it (an option's children are presentational), named for what a press does, and a press stars
 * the model without picking it. The option keeps its id and selection for the list's
 * `aria-activedescendant`.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { ModelEntry } from '../src/composer/model/model-catalog.ts'
import { ModelList, rowId } from '../src/composer/model/model-list.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const TAB = { id: 'claude', name: 'Claude Code', icon: null, available: true, hint: null }
const entry = (value: string, name: string): ModelEntry => ({
  value,
  name,
  short: name,
  description: null,
  provider: null,
  tab: TAB,
})
const OPUS = entry('opus', 'Opus 5.5')
const SONNET = entry('sonnet', 'Sonnet 5.5')

async function draw(): Promise<{ root: HTMLElement; picked: string[]; starred: string[] }> {
  const picked: string[] = []
  const starred: string[] = []
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <ModelList
        rows={{
          groups: [
            { name: null, rows: [OPUS, SONNET].map((each) => ({ entry: each, suffix: null })) },
          ],
          models: [OPUS, SONNET],
        }}
        active={0}
        current="opus"
        favourites={['sonnet']}
        idPrefix="mp"
        empty="No Models"
        setActive={() => undefined}
        pick={(each) => picked.push(each.value)}
        star={(each, on) => starred.push(`${each.value} ${on ? 'on' : 'off'}`)}
      />,
    )
  })
  return { root: root as unknown as HTMLElement, picked, starred }
}

test('the star is beside the option, never inside it, named for what it does', async () => {
  const { root, picked, starred } = await draw()
  const options = [...root.querySelectorAll('[role="option"]')]
  expect(options.map((option) => option.id)).toEqual([rowId('mp', 0), rowId('mp', 1)])
  expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false'])
  for (const option of options) expect(option.querySelector('button')).toBeNull()
  const stars = [...root.querySelectorAll<HTMLButtonElement>('.lx-model-star')]
  expect(stars.map((star) => star.getAttribute('aria-label'))).toEqual([
    'Add to favourites',
    'Remove from favourites',
  ])
  // The row that holds both is no list item of its own to assistive tools.
  expect(stars[0]?.parentElement?.getAttribute('role')).toBe('none')
  await act(async () => {
    stars[0]?.click()
    ;(options[1] as HTMLElement | undefined)?.click()
  })
  expect(starred).toEqual(['opus on'])
  expect(picked).toEqual(['sonnet'])
})
