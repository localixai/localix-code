/**
 * What a person sees of an agent's call in the window's pages, and their Stop: every page the call
 * reaches has the button from the moment it is acted in until the call ends, however it ends, with
 * no flicker between two steps, and pressing it on any of them ends the call wherever it is now.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { useLayoutEffect } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { setPageWorkStop, usePageWorking } from '@localix-code/ui'

// The button as a page's bar draws it.
import { StopAgent } from '../../../packages/ui/src/web/web-bar.tsx'
import { rig } from './support/window-hands.ts'

const dom = new Window({ url: 'http://localhost/' })
const saved = new Map<string, unknown>()
const put = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
for (const [name, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  // Drawn as the app is, on React's own time.
  IS_REACT_ACT_ENVIRONMENT: false,
})) {
  saved.set(name, Reflect.get(globalThis, name))
  put(name, value)
}

const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})
afterAll(async () => {
  // What React still has to do, done while there is a page.
  await Bun.sleep(5)
  dom.close()
  for (const [name, value] of saved) put(name, value)
})

/** A page's button, each time it comes and goes written down. */
function Bar({ id, words }: { readonly id: string; readonly words: string[] }) {
  const working = usePageWorking(id)
  useLayoutEffect(() => void words.push(working ? 'on' : 'off'), [working, words])
  return (
    <div data-page={id}>
      <StopAgent page={id} />
    </div>
  )
}

/** Chat `c`'s window, pages `first` and `second` open in it, each probe call of `held` (`page name`)
 *  answered only when the test says. */
async function watched(held: (page: string, name: string) => boolean) {
  const waiting: (() => void)[] = []
  const made = rig((page, name) => {
    if (!held(page, name)) return null
    const { promise, resolve } = Promise.withResolvers<unknown>()
    waiting.push(() => resolve({ navigating: false }))
    return promise
  })
  ends.push(setPageWorkStop(made.window.stop))
  const hands = made.window.hands('c')
  const host = document.createElement('div')
  document.body.append(host)
  const root: Root = createRoot(host)
  ends.push(() => root.unmount())
  const logs = new Map<string, string[]>()
  const draw = () =>
    root.render(
      made.pageIds('c').map((id) => {
        const words = logs.get(id) ?? []
        logs.set(id, words)
        return <Bar key={id} id={id} words={words} />
      }),
    )
  /** An action begun, its end told as words. */
  const call = (action: string, input: Record<string, unknown>) =>
    Promise.resolve(hands.acts[action]?.({ action, ...input })).then(
      (said) => JSON.stringify(said),
      (error: unknown) => String(error),
    )
  /** What was begun gone as far as it goes, and drawn. */
  const turn = async () => {
    for (let at = 0; at < 8; at += 1) {
      draw()
      await Bun.sleep(1)
    }
  }
  const button = (id: string) =>
    host.querySelector<HTMLButtonElement>(`[data-page="${id}"] button[aria-label="Stop the Agent"]`)
  const stops = () => made.pageIds('c').map((id) => button(id) !== null)
  const answer = () => {
    for (const one of waiting.splice(0)) one()
  }
  return { ...made, call, turn, stops, answer, logs, press: (id: string) => button(id)?.click() }
}

/** The same with two pages open, the second used last. */
async function two(held: (at: number, name: string) => boolean) {
  let ids: readonly string[] = []
  const seen = await watched((page, name) => held(ids.indexOf(page), name))
  await seen.call('open', { url: 'https://a.test/' })
  await seen.call('open', { url: 'https://b.test/' })
  ids = seen.pageIds('c')
  await seen.turn()
  for (const words of seen.logs.values()) words.length = 0
  const [first = '', second = ''] = ids
  return { ...seen, first, second }
}

const settling = (_: unknown, name: string) => name === 'settle'
/** A step that clicks in page `id`. */
const click = (id: string) => ({ action: 'interact', tab: `p:${id}`, click: 'e1' })

describe('Stop the Agent', () => {
  test('is on a page the call itself opens, and ends the call', async () => {
    const seen = await watched(settling)
    const done = seen.call('steps', { steps: ['open a.test', 'click Pay', 'click Pay'] })
    await seen.turn()
    expect(seen.stops()).toEqual([true])
    seen.press(seen.pageIds('c')[0] ?? '')
    expect(await done).toContain('Stopped at step 2 of 3: step 3 was not done.')
    await seen.turn()
    expect(seen.stops()).toEqual([false])
    expect(seen.asked.filter((line) => line.includes(' act '))).toHaveLength(1)
  })

  test('is on a new page while the page it opened loads', async () => {
    const seen = await watched((_, name) => name === 'snapshot')
    const done = seen.call('open', { url: 'https://a.test/' })
    await seen.turn()
    expect(seen.stops()).toEqual([true])
    seen.press(seen.pageIds('c')[0] ?? '')
    expect(await done).toContain('the person stopped your work')
  })

  for (const [what, action, input] of [
    ['an act', 'interact', (id: string) => ({ tab: `p:${id}`, click: 'e1' })],
    ['steps', 'steps', (id: string) => ({ steps: [click(id)] })],
  ] as const) {
    test(`is on the page ${what} names, not on the one used last`, async () => {
      const seen = await two(settling)
      const done = seen.call(action, input(seen.first))
      await seen.turn()
      expect(seen.stops()).toEqual([true, false])
      seen.answer()
      await done
      await seen.turn()
      expect(seen.stops()).toEqual([false, false])
    })
  }

  test('is on a page as it is pictured', async () => {
    const seen = await two((_, name) => name === 'locate')
    const done = seen.call('screenshot', { tab: `p:${seen.first}`, selector: '#pay' })
    await seen.turn()
    expect(seen.stops()).toEqual([true, false])
    seen.press(seen.first)
    expect(await done).toContain('the person stopped your work')
  })
})

describe('Stop the Agent over a call of several pages', () => {
  test('comes once to each page of a call and stays until the call ends', async () => {
    const seen = await two(settling)
    const { first, second } = seen
    const done = seen.call('steps', {
      steps: [click(first), click(first), click(second), click(first)],
    })
    const shown: boolean[][] = []
    for (let at = 0; at < 4; at += 1) {
      await seen.turn()
      shown.push(seen.stops())
      seen.answer()
    }
    await done
    await seen.turn()
    expect(shown).toEqual([
      [true, false],
      [true, false],
      [true, true],
      [true, true],
    ])
    expect(seen.logs.get(seen.first)).toEqual(['on', 'off'])
    expect(seen.logs.get(seen.second)).toEqual(['on', 'off'])
  })

  test('on a page the call has left ends it in the page it is in now', async () => {
    const seen = await two(settling)
    const done = seen.call('steps', {
      steps: [click(seen.first), click(seen.second), click(seen.second)],
    })
    await seen.turn()
    seen.answer()
    await seen.turn()
    seen.press(seen.first)
    const said = await done
    expect(said).toContain('2. ')
    expect(said).toContain('the person stopped your work')
    expect(seen.asked.filter((line) => line.includes(' act '))).toHaveLength(2)
    await seen.turn()
    expect(seen.stops()).toEqual([false, false])
  })

  test('leaves the steps after it undone: no tab is opened, and none loads', async () => {
    const seen = await two(settling)
    const { first, second } = seen
    const loaded = seen.opened.length
    const done = seen.call('steps', {
      steps: [click(first), 'open https://c.test/', click(second)],
    })
    await seen.turn()
    seen.press(first)
    const said = await done
    await seen.turn()
    expect(seen.pageIds('c')).toEqual([first, second])
    expect(seen.opened).toHaveLength(loaded)
    expect(said).toContain(`1. p:${first}: Clicked e1.`)
    expect(said).toContain(
      'the person stopped your work in this page; ask them before acting in it again. Stopped at step 1 of 3: steps 2-3 were not done.',
    )
  })

  test("leaves another call of the chat's to go on in a page it does not share", async () => {
    const seen = await two(settling)
    const here = seen.call('interact', { tab: `p:${seen.first}`, click: 'e1' })
    const there = seen.call('interact', { tab: `p:${seen.second}`, click: 'e1' })
    await seen.turn()
    expect(seen.stops()).toEqual([true, true])
    seen.press(seen.first)
    expect(await here).toContain('the person stopped your work')
    await seen.turn()
    expect(seen.stops()).toEqual([false, true])
    seen.answer()
    expect(await there).not.toContain('the person stopped')
  })

  test('is on no page for a call that reaches none', async () => {
    const seen = await two(settling)
    await seen.call('guide', { topic: 'pages' })
    await seen.call('interact', { tab: 'p:none', click: 'e1' })
    await seen.turn()
    expect([...seen.logs.values()]).toEqual([[], []])
  })
})
