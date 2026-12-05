/**
 * "/" always answers: with the agent's commands known, the list filters them and says when none
 * matches; with none said yet (an agent that has not started a chat), the list still opens and
 * says so, rather than nothing happening.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { CommandView } from '@localix-code/contracts'

import { SuggestPopup } from '../src/composer/suggest-popup.tsx'
import type { Suggestions } from '../src/composer/use-suggest.ts'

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

const trigger = (query: string) => ({
  trigger: 'command' as const,
  query,
  start: 0,
  end: query.length + 1,
})

async function shown(open: Suggestions): Promise<Element> {
  const root = page.document.createElement('div') as unknown as Element
  page.document.body.append(root as never)
  await act(async () => {
    createRoot(root).render(
      <SuggestPopup
        open={open}
        active={0}
        setActive={() => undefined}
        pick={() => undefined}
        jump={() => undefined}
        idPrefix="t"
      />,
    )
  })
  return root
}

const note = (root: Element) => root.querySelector('.lx-sw-note')?.textContent ?? null

test('with no commands said yet, "/" opens the list and says so', async () => {
  const root = await shown({ kind: 'command', trigger: trigger(''), items: [], known: false })
  expect(note(root)).toBe('No commands yet')
})

test('with commands known, a query that matches none says so', async () => {
  const root = await shown({ kind: 'command', trigger: trigger('zz'), items: [], known: true })
  expect(note(root)).toBe('No such command')
})

test('with commands that match, they are listed and nothing more is said', async () => {
  const items: CommandView[] = [
    { name: 'compact', description: 'Compact the chat', hint: null, skill: false },
  ]
  const root = await shown({ kind: 'command', trigger: trigger('co'), items, known: true })
  expect(root.querySelectorAll('[role="option"]').length).toBe(1)
  expect(note(root)).toBeNull()
})
