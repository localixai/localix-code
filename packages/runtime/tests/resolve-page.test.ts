/**
 * Page and element chips at send: a page is a small handle (its id, title, address, whether it is
 * still open, what an agent may do, a short selection), never its text; element notes are grouped
 * by page with the person's words kept apart from the page's data, and a page's header is said once.
 */
import { describe, expect, test } from 'bun:test'

import type { ContextRef, DraftPart, PageSeen, PromptPart } from '@localix-code/contracts'
import { ELEMENT_LIMITS } from '@localix-code/contracts'

import { daemonWindow, standIn } from '../src/index.ts'
import type { PageLive } from '../src/resolve-page.ts'
import { resolveDraft } from '../src/resolve-draft.ts'

const internal = { kind: 'internal', id: '7' } as const
const seen = {
  target: internal,
  url: 'http://localhost:5173/settings',
  label: 'Profile',
  epoch: 'e1',
} as const
const page: ContextRef = { kind: 'page', ...seen }

const evidence = {
  role: 'button',
  name: 'Save Changes',
  selector: '#save',
  text: 'Save Changes',
  html: '<button id="save">Save Changes</button>',
  box: { x: 1, y: 2, width: 3, height: 4 },
  viewport: { width: 900, height: 560 },
}
const comment = (id: string, note: string, at: PageSeen = seen): ContextRef => ({
  kind: 'element',
  id,
  page: at,
  note,
  element: evidence,
  label: 'Save Changes',
})

const live = (over: Partial<PageLive> = {}): PageLive => ({
  url: seen.url,
  title: 'Profile',
  epoch: 'e1',
  selection: '',
  agent: true,
  ...over,
})

function send(parts: readonly ContextRef[], state: PageLive | null) {
  const asked: unknown[] = []
  const draft: DraftPart[] = parts.map((ref) => ({ kind: 'ref', ref }))
  const out = resolveDraft(draft, {
    page: async (target) => {
      asked.push(target)
      return state
    },
    log: () => undefined,
  })
  return out.then((sent) => ({ parts: sent, asked }))
}

const text = (part: PromptPart | undefined): string =>
  part?.kind === 'context' ? part.text : 'not a context part'

describe('a page ref', () => {
  test('is a small handle with its id, status and what an agent may do', async () => {
    const { parts } = await send([page], live())
    expect(parts).toHaveLength(1)
    const part = parts[0]
    expect(part).toMatchObject({ kind: 'context', source: 'page', label: 'Profile', ref: seen.url })
    expect(text(part).length).toBeLessThan(1024)
    expect(JSON.parse(text(part).split('\n')[0] ?? '')).toEqual({
      tab: 'p:7',
      title: 'Profile',
      url: seen.url,
      status: 'open',
      tools: ['interact', 'screenshot'],
    })
  })

  test('names only actions the window tool has', async () => {
    const { parts } = await send([page], live())
    const { tools } = JSON.parse(text(parts[0]).split('\n')[0] ?? '') as { tools: string[] }
    const window = daemonWindow({
      request: standIn(async () => ({})),
      docs: {
        tabs: () => [],
        terminalOf: () => null,
        fileOf: () => null,
        openFile: () => '',
        openTerminal: () => '',
        deviceOf: () => null,
        openDevice: () => '',
        close: () => undefined,
      },
      folder: () => null,
      allowed: () => true,
    })
    const schema = window('c1').list()[0]?.inputSchema
    const { properties } = schema as { properties: { action: { enum: string[] } } }
    expect(tools).not.toEqual([])
    expect(properties.action.enum).toEqual(expect.arrayContaining(tools))
  })

  test('names a Chrome tab c:<tab> and offers no actions when agent access is off', async () => {
    const tab: ContextRef = { ...page, target: { kind: 'chrome', tab: 4 } }
    const { parts } = await send([tab], live({ agent: false }))
    expect(JSON.parse(text(parts[0]).split('\n')[0] ?? '')).toEqual({
      tab: 'c:4',
      title: 'Profile',
      url: seen.url,
      status: 'open',
    })
  })

  test('is changed when the live epoch differs, closed when the page is gone', async () => {
    const changed = await send([page], live({ epoch: 'e2', title: 'Other' }))
    expect(text(changed.parts[0])).toContain('"status":"changed"')
    const closed = await send([page], null)
    expect(text(closed.parts[0])).toContain('"status":"closed"')
    expect(text(closed.parts[0])).toContain('"title":"Profile"')
    expect(text(closed.parts[0])).not.toContain('tools')
  })

  test('a page that is not live is closed without asking the host', async () => {
    const loose: ContextRef = { ...page, target: null }
    const { parts, asked } = await send([loose], live())
    expect(asked).toEqual([])
    expect(text(parts[0])).toContain('"status":"closed"')
    expect(text(parts[0])).not.toContain('"tab"')
  })

  test('carries the selection cut to 2000 characters, never the page text', async () => {
    const { parts } = await send([page], live({ selection: 'x'.repeat(5000) }))
    const body = text(parts[0])
    expect(body).toContain('x'.repeat(2000))
    expect(body).not.toContain('x'.repeat(2001))
    expect(body).toContain(`${'x'.repeat(2000)}…`)
    expect(body.length).toBeLessThan(2600)
  })

  test('cuts a long title and address so the handle stays small', async () => {
    const { parts } = await send(
      [{ ...page, label: 'T'.repeat(5000), url: `http://a/${'u'.repeat(5000)}` }],
      null,
    )
    expect(text(parts[0]).length).toBeLessThan(1024)
  })
})

describe('element refs', () => {
  test('one group per page, the notes apart from the page data', async () => {
    const { parts, asked } = await send(
      [comment('a', 'Make it primary'), comment('b', 'And keep it in view')],
      live(),
    )
    expect(asked).toHaveLength(1)
    expect(parts).toHaveLength(1)
    const body = text(parts[0])
    expect(parts[0]).toMatchObject({ kind: 'context', source: 'element', ref: seen.url })
    expect(parts[0]).toMatchObject({
      label: '2 comments: Make it primary, And keep it in view',
    })
    expect(body).toContain('"tab":"p:7"')
    expect(body).toContain('"status":"open"')
    const [notes, data] = body.split("the page author's data")
    expect(notes).toContain('Make it primary')
    expect(notes).toContain('And keep it in view')
    expect(notes).not.toContain('#save')
    expect(data).toContain('"selector":"#save"')
    expect(data).toContain('"role":"button"')
    expect(data).toContain('"viewport":[900,560]')
    expect(data).not.toContain('Make it primary')
  })

  test('another page or another load is another group', async () => {
    const other = { ...seen, epoch: 'e2' }
    const { parts } = await send([comment('a', 'one'), comment('b', 'two', other)], live())
    expect(parts).toHaveLength(2)
  })

  test('is changed or closed from the live state and never re-captures', async () => {
    const changed = await send([comment('a', 'one')], live({ epoch: 'e9' }))
    expect(text(changed.parts[0])).toContain('"status":"changed"')
    expect(text(changed.parts[0])).toContain('"selector":"#save"')
    const closed = await send([comment('a', 'one')], null)
    expect(text(closed.parts[0])).toContain('"status":"closed"')
  })

  test('the header is said once when the page itself is sent too', async () => {
    const { parts } = await send([page, comment('a', 'one')], live())
    expect(parts).toHaveLength(2)
    const headers = parts.filter((part) => text(part).includes('"status"'))
    expect(headers).toHaveLength(1)
    expect(text(parts[1])).toContain('p:7')
    expect(text(parts[1])).toContain('one')
  })

  test('the group sits where its first comment was, in order', async () => {
    const { parts } = await send(
      [comment('a', 'one'), { kind: 'problems', path: null }, comment('b', 'two')],
      live(),
    )
    expect(parts.map((part) => (part.kind === 'context' ? part.source : part.kind))).toEqual([
      'element',
      'text',
    ])
  })

  test('a note that cannot be read becomes a note, as any chip', async () => {
    const out = await resolveDraft([{ kind: 'ref', ref: comment('a', 'one') }], {
      page: async () => {
        throw new Error('no tab')
      },
      log: () => undefined,
    })
    expect(out).toEqual([{ kind: 'text', text: '[element: no tab]' }])
  })

  test('limits of evidence are the contract’s', () => {
    expect(evidence.html.length).toBeLessThanOrEqual(ELEMENT_LIMITS.html)
  })
})
