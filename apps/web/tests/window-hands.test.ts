/**
 * The agent's hands in the window's own pages (`hands/window-hands.ts`), over fake pages and a
 * fake probe: a page the agent opens is a page tab of its chat's session alone, started at the
 * address and followed to its load; it reads and acts through the probe, its tab is listed as the
 * window's browser, a picture is cropped to an element the probe locates, and closing it closes
 * its tab.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionId, SessionRow, SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import type { FilesPort } from '@localix-code/ui'
import { createPageStore } from '@localix-code/ui'
import { EMPTY_STATE } from '@localix-code/view'

import { agentWindow } from '../src/host/agent-window.ts'
import { openedBy } from '../src/host/platform/opened-by.ts'
import { drawn, rig, text } from './support/window-hands.ts'

// The store tells its page a frame later; there is no page here to draw one.
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })

const files = () => ({}) as FilesPort

/** `url` asked for in a page that shows a.test while its load of b.test is on its way: the address
 *  told stays the shown page's until the other's load commits. */
async function openWhileLeaving(url: string): Promise<{ said: string; went: readonly string[] }> {
  const { window, docs, tell, went } = rig()
  const shown = { title: '', back: false, forward: false, failed: null }
  drawn.ids.add('left')
  docs.change('c', (now) => ({
    ...now,
    docs: [...now.docs, { kind: 'page', id: 'left', url: 'https://a.test/' }],
    front: 'p:left',
  }))
  tell('left', { ...shown, url: 'https://a.test/', loading: true, epoch: 'a' })
  const said = window.hands('c').acts['open']?.({ action: 'open', tab: 'p:left', url })
  // The ask has followed the load by the next turn, and then the other site's page comes.
  await new Promise((next) => void setTimeout(next, 0))
  tell('left', { ...shown, url: 'https://b.test/', loading: true, epoch: 'b' })
  tell('left', { ...shown, url: 'https://b.test/', loading: false, epoch: 'b' })
  return { said: text(await said), went }
}

describe("the agent's hands in the window's pages", () => {
  test('a page opened is a tab of its chat alone, started at the address and read', async () => {
    const { window, opened, went, pageIds } = rig()
    const hands = window.hands('chat-1')
    const said = text(await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' }))
    const [id] = pageIds('chat-1')
    expect(id).toBeDefined()
    expect(pageIds('chat-2')).toEqual([])
    // The new tab opens directly at the asked address and never calls pages.go redundantly.
    expect(opened).toEqual([`${id} http://localhost:3000`])
    expect(went).toEqual([])
    expect(said).toStartWith(`p:${id} (browser): Opened http://localhost:3000.`)
    expect(said).toContain('button "Pay"')
    expect(said).toContain('http://localhost:3000')
    expect(said).not.toContain('about:blank')
    expect(hands.owns(null)).toBe(true)
    expect(hands.owns(`p:${id}`)).toBe(true)
    expect(hands.tabs()).toEqual([
      { key: `p:${id}`, kind: 'browser, internal', shown: true, detail: 'Shop — localhost:3000' },
    ])
  })

  test('re-opening the same already-loaded URL returns without redundantly navigating', async () => {
    const { window, went, pageIds } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [id] = pageIds('c')
    const again = text(
      await hands.acts['open']?.({ action: 'open', tab: `p:${id}`, url: 'localhost:3000' }),
    )
    expect(again).toStartWith(`p:${id} (browser): Opened http://localhost:3000.`)
    expect(went).toEqual([])
  })

  test('a tab stuck loading about:blank does not block navigating to the requested URL', async () => {
    const { window, docs, tell, went } = rig()
    const hands = window.hands('c')
    // Simulate a pre-existing tab stuck in loading on about:blank (never commits an epoch).
    drawn.ids.add('stuck')
    docs.change('c', (now) => ({
      ...now,
      docs: [...now.docs, { kind: 'page', id: 'stuck', url: 'about:blank' }],
      front: 'p:stuck',
    }))
    tell('stuck', {
      url: 'about:blank',
      title: '',
      loading: true,
      back: false,
      forward: false,
      failed: null,
      epoch: null,
    })
    const said = text(
      await hands.acts['open']?.({ action: 'open', tab: 'p:stuck', url: 'localhost:3000' }),
    )
    expect(said).toStartWith('p:stuck (browser): Opened http://localhost:3000.')
    expect(went).toEqual(['stuck http://localhost:3000'])
  })

  test('a page leaving the asked address for another site is brought back to it', async () => {
    const { said, went } = await openWhileLeaving('https://a.test/')
    expect(said).toStartWith('p:left (browser): Opened https://a.test/.')
    expect(went).toEqual(['left https://a.test/'])
  })

  test('a page already on its way to the asked address is not loaded twice', async () => {
    const { said, went } = await openWhileLeaving('https://b.test/')
    expect(said).toStartWith('p:left (browser): Opened https://b.test/.')
    expect(went).toEqual([])
  })
})

describe('what comes after an act in a page', () => {
  test("the person's stop as a page settles tells the act done and ends the call there", async () => {
    const { window, asked, pageIds } = rig((_page, name) =>
      name === 'settle' ? new Promise(() => undefined) : null,
    )
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [id = ''] = pageIds('c')
    const run = hands.acts['steps']?.({ action: 'steps', steps: ['click e1', 'click e1'] })
    while (!asked.some((line) => line.includes(' settle '))) await Bun.sleep(0)
    window.stop(id)
    // Steps that missed one are an error that says what each came to.
    const said = await Promise.resolve(run).then(
      () => 'no error',
      (error: unknown) => String(error),
    )
    expect(said).toContain('Clicked e1.')
    expect(said).toContain('the person stopped your work in this page')
    expect(said).toContain('Stopped at step 1 of 2: step 2 was not done.')
    expect(asked.filter((line) => line.includes(' act '))).toHaveLength(1)
    // The stop was of that call: the agent's next one, once the person said so, reads the page,
    // which is as it was last read.
    const next = text(await hands.acts['interact']?.({ action: 'interact' }))
    expect(next).toContain('no visible change')
  })

  test("a page gone after an act is told in the look that follows, not as the page's words", async () => {
    const { window, probes } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const call = probes.call
    let gone = false
    Object.assign(probes, {
      call: async (page: string, name: string, args: unknown) => {
        gone ||= name === 'answers'
        if (gone) throw new Error('no page p1')
        return call(page, name, args)
      },
    })
    const said = text(await hands.acts['interact']?.({ action: 'interact', click: 'e1' }))
    expect(said).toContain('Clicked e1.')
    expect(said).toContain('### Page\nThe page could not be read: no page p1')
    expect(said).not.toContain('untrusted')
  })
})

describe('a tab a page opens', () => {
  test("under an agent's press is its chat's, told with its page in the answer", async () => {
    const asks = { next: 'https://docs.test/' as string | null }
    const { window, pageIds, opened } = rig((page, name) => {
      if (name === 'act' && asks.next !== null) openedBy(page, asks.next)
      return null
    })
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const press = async () =>
      text(await hands.acts['interact']?.({ action: 'interact', click: 'e1' }))
    const said = await press()
    const [first = '', made = ''] = pageIds('c')
    expect(opened).toEqual([`${first} http://localhost:3000`, `${made} https://docs.test/`])
    expect(said).toStartWith(`p:${first}: Clicked e1.`)
    expect(said).toContain(`It opened p:${made}, a tab of yours now`)
    expect(said.split(`## p:${made}`)[1]).toContain('https://docs.test/')
    // An address a tab of the chat shows already comes forward there, as a person's press has it.
    await press()
    expect(pageIds('c')).toEqual([first, made])
    asks.next = null
    expect(await press()).not.toContain('It opened')
    // With no call in the page the window's own way takes it.
    expect(openedBy(first, 'https://docs.test/')).toBe(false)
  })
})

describe("acting in the window's pages and Chrome access", () => {
  test('an act goes through the probe on the snapshot the agent read', async () => {
    const { window, asked } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const said = text(await hands.acts['interact']?.({ action: 'interact', click: 'e1' }))
    expect(said).toContain('Clicked e1')
    expect(asked.some((line) => line.includes(' act {"op":"click","ref":"e1","epoch":"1"}'))).toBe(
      true,
    )
  })

  test('an address in a page already open moves it, followed to its load', async () => {
    const { window, opened } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [tab] = hands.tabs()
    const said = text(
      await hands.acts['interact']?.({
        action: 'interact',
        tab: tab?.key,
        url: 'localhost:3000/cart',
      }),
    )
    expect(said).toContain('Opened http://localhost:3000/cart.')
    expect(opened).toHaveLength(1)
  })

  test('a picture is of the page, or cropped to the element the probe locates', async () => {
    const { window } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const whole = await hands.acts['screenshot']?.({ action: 'screenshot' })
    expect(whole).toMatchObject({ images: [{ data: 'whole' }] })
    const cropped = await hands.acts['screenshot']?.({ action: 'screenshot', selector: '#pay' })
    expect(cropped).toMatchObject({ images: [{ data: '10,20' }] })
  })

  test('closing a page closes its tab', async () => {
    const { window, pageIds } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const [tab] = hands.tabs()
    expect(text(await hands.acts['close']?.({ action: 'close', tab: tab?.key }))).toBe(
      `Closed ${tab?.key}.`,
    )
    expect(pageIds('c')).toEqual([])
    expect(hands.owns(null)).toBe(false)
  })

  test('a page no chat of this agent has is refused, naming those it has', async () => {
    const { window } = rig()
    const hands = window.hands('c')
    await hands.acts['open']?.({ action: 'open', url: 'localhost:3000' })
    const interact = hands.acts['interact']
    if (interact === undefined) throw new Error('no interact')
    const why = await interact({ action: 'interact', tab: 'p:other' }).then(
      () => 'no error',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    )
    expect(why).toStartWith('there is no page `p:other` beside this chat')
  })

  test('agentWindow offers Chrome access even when the host has no internal pages', () => {
    const { docs } = rig()
    const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
    const win = agentWindow({ store, docs, files, act: () => undefined }, null)
    try {
      expect(win.hands).toBeUndefined()
      expect(win.chrome).toBeDefined()
      expect(win.chrome?.()).toMatchObject({
        agentAccess: expect.any(Boolean),
        agentChrome: expect.any(Boolean),
      })
    } finally {
      win.release()
    }
  })
})

test("agentWindow gives each chat's own folder, of its row or of the chat just made", () => {
  const { docs } = rig()
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const win = agentWindow({ store, docs, files, act: () => undefined }, null)
  const made: SessionView = {
    id: sessionId('made') as SessionId,
    title: '',
    cwd: '/w/new',
    harness: null,
    open: 'live',
    turn: { state: 'idle', since: null, stopReason: null },
    items: [],
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: null,
    suggestions: [],
    subagents: [],
    background: [],
  }
  const row: SessionRow = {
    id: sessionId('phone') as SessionId,
    title: '',
    cwd: '/w/a',
    harness: null,
    turn: 'idle',
    updatedAt: 0,
    orderAt: 0,
    createdAt: null,
  }
  const state = { ...EMPTY_STATE, sessions: [row], open: { [made.id]: made } }
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state }] })
  try {
    expect(['phone', 'made', 'other'].map((chat) => win.folder(chat))).toEqual([
      '/w/a',
      '/w/new',
      null,
    ])
  } finally {
    win.release()
  }
})
