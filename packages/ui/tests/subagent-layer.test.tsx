/**
 * A subagent's layer as a person moves in it: its head is one line (Back and the path from the
 * chat), and a host's own Back (the phone's system key, told through `Slots.useLayer`) goes up one
 * level as the head's Back does, then to the chat.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'

import type { SubagentView } from '@localix-code/contracts'
import { SlotsProvider } from '../src/slots.tsx'
import { SubagentLayer } from '../src/session/subagents/subagent-layer.tsx'
import { SubagentsProvider, useSubagents } from '../src/session/subagents/subagents-context.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    // The path measures its edges (`use-edges.ts`); the page has nothing to lay out.
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

function agent(id: string, parent: string | null): SubagentView {
  return {
    id,
    name: id,
    title: `task of ${id}`,
    phase: 'done',
    background: false,
    parent,
    startedAt: 1000,
    endedAt: 13_000,
    report: null,
    stop: 'call',
  }
}

const ALL = [agent('explore', null), agent('deeper', 'explore')]

/** The open layer, as the transcript draws it; `start` is opened first. */
function Shown({ start }: { readonly start: string }) {
  const subagents = useSubagents()
  useEffect(() => subagents.open(start), [])
  const opened = subagents.shown === null ? undefined : subagents.byId.get(subagents.shown)
  return opened ? <SubagentLayer key={opened.id} subagent={opened} turn="idle" /> : null
}

/** The host's layer stack: the newest open layer's close is what its Back calls. */
function stack() {
  const open: (() => void)[] = []
  const useLayer = (shown: boolean, close: () => void) => {
    useEffect(() => {
      if (!shown) return undefined
      open.push(close)
      return () => void open.splice(open.indexOf(close), 1)
    }, [shown])
  }
  return { open, useLayer, back: () => open.at(-1)?.() }
}

test("the host's Back goes up a level, then to the chat, leaving no layer behind", async () => {
  const host = stack()
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () =>
    root.render(
      <SlotsProvider value={{ useLayer: host.useLayer }}>
        <SubagentsProvider session="s1" all={ALL} items={[]}>
          <Shown start="deeper" />
        </SubagentsProvider>
      </SlotsProvider>,
    ),
  )
  const where = () =>
    [...element.querySelectorAll('.lx-crumb')].map((n) => n.textContent).join(' › ')
  expect(where()).toBe('Chat › explore › deeper')
  expect(element.querySelectorAll('header')).toHaveLength(1)
  expect(host.open).toHaveLength(1)

  await act(async () => host.back())
  expect(where()).toBe('Chat › explore')
  expect(host.open).toHaveLength(1)

  await act(async () => host.back())
  expect(element.querySelector('.lx-subagent-layer')).toBeNull()
  expect(host.open).toHaveLength(0)

  await act(async () => root.unmount())
  element.remove()
})
