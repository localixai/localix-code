//! The chat's client over the window's pipe: the frames of a link become the core's events in the
//! order the window sent them, the core speaks to localixd through the pipe, a link that ended
//! reaches the core after what came before it, an older link's late frames are dropped, and the
//! core's restart asks the window for a new link only once the one it had is gone.
import { describe, expect, test } from 'bun:test'
import type { HostMessage, Route, ViewState } from '@localix-code/contracts'
import { applyAll, EMPTY_STATE } from '@localix-code/view'
import { createClient, type Notice } from './client'
import { agent, hello } from './test-acp'

const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

interface Sent { readonly id?: number; readonly method?: string; readonly params?: Record<string, unknown> }

function tab() {
  const sent: Sent[] = []
  const asks: Record<string, unknown>[] = []
  const relinks: number[] = []
  const updates: number[] = []
  const notices: Notice[] = []
  // What the page's store would show: the view the core's ops add up to, its route and setup.
  const shown = { view: EMPTY_STATE as ViewState, route: { kind: 'home' } as Route, setup: null as string | null }
  const posted: HostMessage[] = []
  const post = (message: HostMessage) => {
    posted.push(message)
    if (message.type === 'ops') shown.view = applyAll(shown.view, message.ops)
    else if (message.type === 'route') shown.route = message.route
    else if (message.type === 'setup') shown.setup = message.step
  }
  const client = createClient({
    post,
    notify: (notice) => notices.push(notice),
    wire: (text) => sent.push(JSON.parse(text) as Sent),
    send: (ask) => asks.push(ask),
    relink: () => relinks.push(relinks.length),
    update: () => updates.push(updates.length),
    menu: () => {},
    copy: () => {},
    log: quiet,
  })
  const answer = (method: string, result: unknown, link = 1) => {
    const asked = sent.findLast((message) => message.method === method)
    client.frame('batch', [{ jsonrpc: '2.0', id: asked?.id, result }], link)
  }
  return { client, sent, asks, relinks, updates, answer, shown, notices, posted }
}

/** localixd's `initialize` answer from a release that speaks protocol 4, older than the chat's. */
const older = () => ({ ...hello(), capabilities: { _meta: { 'ai.localix/protocol': 4 } } })

describe('a localixd older than the chat', () => {
  // The window keeps localixd up to date: the chat's Install asks it to update now and link
  // again, the one action of a problem the chat draws.
  test('offers the window’s update as its one action', async () => {
    const { client, answer, shown, updates } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    answer('initialize', older())
    await settle()
    expect(shown.view.host.daemon).toEqual(['install'])
    expect(shown.view.connection.problem?.actions).toContain('install')
    client.act({ type: 'daemon', action: 'install' })
    expect(updates).toEqual([0])
  })

  test('says so plainly when the window has no newer release to install', async () => {
    const { client, answer, shown } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    answer('initialize', older())
    await settle()
    expect(client.frame('newest', {})).toBe(true)
    await settle()
    expect(shown.view.connection.problem?.detail).toBe(
      "No localixd release speaks this client's protocol yet. Update localixd when one is out, or install the matching version by hand.",
    )
    expect(shown.view.connection.problem?.actions).toEqual(['logs'])
  })
})

describe('the client over the window’s pipe', () => {
  test('a link that began connects as Localix Code and the chat is ready', async () => {
    const { client, sent, answer, shown } = tab()
    client.frame('begun', { folder: '/w/shop', version: '0.5.0' }, 1)
    expect(sent[0]?.method).toBe('initialize')
    expect(sent[0]?.params?.['info']).toEqual({ name: 'localix-code', title: 'Localix Code', version: '0.5.0' })
    expect(sent[0]?.params?.['capabilities']).toEqual({
      elicitation: { form: {}, url: {} },
      _meta: { 'ai.localix/protocol': 5 },
    })
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    const { view, route } = shown
    expect(view.connection.phase).toBe('ready')
    expect(view.connection.harnesses.map((harness) => String(harness.id))).toEqual(['claude-acp'])
    expect(route).toEqual({ kind: 'home' })
    expect(sent.map((message) => message.method)).toContain('session/list')
  })

  test('a first message the window gives (a card run in a chat) starts a session once localixd is up', async () => {
    const { client, sent, answer } = tab()
    client.frame('start', { prompt: 'Work card c3 of this project\'s board' })
    client.frame('begun', { folder: '/w/shop' }, 1)
    await settle()
    expect(sent.some((message) => message.method === 'session/new')).toBe(false)
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    const started = sent.filter((message) => message.method === 'session/new')
    expect(started).toHaveLength(1)
    expect(started[0]?.params?.['cwd']).toBe('/w/shop')
    answer('session/new', { sessionId: 's-card' })
    await settle()
    const prompted = sent.find((message) => message.method === 'session/prompt')
    expect(JSON.stringify(prompted?.params?.['prompt'])).toContain('Work card c3')
    // Told again (the page linked again), it is not started twice.
    client.frame('begun', { folder: '/w/shop' }, 2)
    answer('initialize', hello([agent('claude-acp')]), 2)
    await settle()
    expect(sent.filter((message) => message.method === 'session/new')).toHaveLength(1)
  })

  test('the chat the tab kept is opened again', async () => {
    const { client, sent, answer, shown } = tab()
    client.frame('begun', { folder: '/w/shop', kept: 's-kept' }, 1)
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    expect(shown.view.open['s-kept' as never]).toBeDefined()
    expect(sent.some((message) => message.method === 'session/resume' && message.params?.['sessionId'] === 's-kept')).toBe(true)
  })

  test('a session the chat opens is given the window’s tools with the token its tab was granted', async () => {
    const { client, sent, answer } = tab()
    const mcp = { url: 'http://127.0.0.1:4100/mcp', token: 'f'.repeat(64) }
    client.frame('begun', { folder: '/w/shop', kept: 's-kept', mcp }, 1)
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    const resumed = sent.find((message) => message.method === 'session/resume')
    expect(resumed?.params?.['mcpServers']).toEqual([
      { type: 'http', name: 'localix-code', url: mcp.url, headers: [{ name: 'Authorization', value: `Bearer ${mcp.token}` }] },
    ])
  })

  test('a link that began with no tools, or a malformed grant, gives its sessions none', async () => {
    for (const mcp of [null, { url: 'http://127.0.0.1:1/mcp' }, { url: 7, token: 't' }]) {
      const { client, sent, answer } = tab()
      client.frame('begun', { folder: '/w/shop', kept: 's-kept', mcp }, 1)
      answer('initialize', hello([agent('claude-acp')]))
      await settle()
      const resumed = sent.find((message) => message.method === 'session/resume')
      expect(resumed?.params?.['mcpServers']).toEqual([])
    }
  })

  test('a link that closed reaches the core, and its restart asks the window for a new one', async () => {
    const { client, answer, relinks, shown } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    answer('initialize', hello([agent('claude-acp')]))
    await settle()
    client.frame('closed', { crashed: true }, 1)
    await settle()
    expect(shown.view.connection.phase).not.toBe('ready')
    // The core waits a second before it starts localixd again.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(relinks.length).toBe(1)
  })

  test('what the chat sits beside is told to the composer as it changes, and only then: the board’s open card, else the session’s terminal', () => {
    const { client, posted } = tab()
    const sights = () => posted.filter((message) => message.type === 'sight')
    const cards = [{ id: 'c3', title: 'Fix the login', column: 'Doing' }]
    const sources = (title: string | null, open: string | null = null) => ({
      changes: { count: 0, folder: 'shop' },
      terminal: title === null ? null : { title },
      commits: [],
      board: { cards, open },
    })
    client.frame('sources', sources('npm run dev'))
    client.frame('sources', sources('npm run dev'))
    expect(sights()).toEqual([{ type: 'sight', sight: { kind: 'terminal', terminal: 'npm run dev' } }])
    client.frame('sources', sources('npm run dev', 'c3'))
    expect(sights().at(-1)).toEqual({ type: 'sight', sight: { kind: 'card', card: 'c3', label: 'Fix the login' } })
    // A card no longer on the board is not offered.
    client.frame('sources', sources(null, 'c9'))
    expect(sights().at(-1)).toEqual({ type: 'sight', sight: null })
  })

  /** What the page shows of `posted`: the panel asked last, shut by every route told after it. */
  const panelOf = (posted: readonly HostMessage[]) => {
    let shown: string | null = null
    for (const message of posted) {
      if ('screen' in message) shown = message.screen
      else if ('route' in message) shown = null
    }
    return shown
  }

  test('a screen the bar asks as the page links outlasts the route the page is told', async () => {
    const { client, posted } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    client.frame('show', { screen: 'daemon' })
    await settle()
    expect(posted.some((message) => 'route' in message)).toBe(true)
    expect(panelOf(posted)).toBe('daemon')
  })

  test('a screen the bar asks of an open chat is shown once, with no route after it', async () => {
    const { client, posted } = tab()
    client.frame('begun', { folder: '/w/shop' }, 1)
    await settle()
    const before = posted.length
    client.frame('show', { screen: 'daemon' })
    await settle()
    expect(posted.slice(before).filter((message) => 'screen' in message)).toHaveLength(1)
    expect(panelOf(posted)).toBe('daemon')
  })

  test('the window’s bar shows a screen of the chat’s own, and nothing for one it has not', () => {
    const { client, posted } = tab()
    expect(client.frame('show', { screen: 'daemon' })).toBe(true)
    expect(posted).toContainEqual({ type: 'show', screen: 'daemon' })
    const before = posted.length
    expect(client.frame('show', { screen: 'nowhere' })).toBe(true)
    expect(posted.length).toBe(before)
  })

  test('an older link’s late frames are dropped', async () => {
    const { client, sent } = tab()
    client.frame('begun', { folder: '/w/shop' }, 2)
    const before = sent.length
    client.frame('begun', { folder: '/w/old' }, 1)
    expect(sent.length).toBe(before)
  })

  test('localixd that could not be installed is the core’s missing daemon', async () => {
    const { client, shown } = tab()
    client.frame('installing', { version: '0.2.1' }, 1)
    expect(shown.setup).toBe('Installing localixd 0.2.1…')
    client.frame('failed', { missing: true, why: 'no network' }, 1)
    await settle()
    expect(shown.setup).toBeNull()
    expect(shown.view.connection.phase).toBe('missing')
  })

  test('a frame neither the link’s nor the window side’s is left to the page', () => {
    const { client } = tab()
    expect(client.frame('unknown', {})).toBe(false)
  })

  test('the window’s file pictures reach the chat as its icon theme, each drawing as data', () => {
    const { client, posted } = tab()
    const table = {
      file: 'file',
      folder: 'folder',
      folderOpen: 'folder-open',
      names: { 'package.json': 'npm' },
      starts: { 'tsconfig.': 'tsconfig' },
      exts: { md: 'markdown', ts: 'ts' },
      svgs: { file: '<svg id="f"/>', folder: '<svg/>', 'folder-open': '<svg/>', npm: '<svg/>', markdown: '<svg id="m"/>', ts: '<svg/>' },
    }
    expect(client.frame('icons', table)).toBe(true)
    const message = posted.at(-1)
    if (message?.type !== 'icons' || !message.theme) throw new Error('no icon theme posted')
    const { theme } = message
    expect(theme.extensions['md']).toBe('markdown')
    expect(theme.names['package.json']).toBe('npm')
    expect(theme.file).toBe('file')
    expect(theme.folderOpen).toBe('folder-open')
    expect(theme.icons['markdown']).toEqual({ kind: 'image', src: `data:image/svg+xml,${encodeURIComponent('<svg id="m"/>')}` })
  })

  test('the window’s tips reach the chat whole, and a list it cannot read is none', () => {
    const { client, posted } = tab()
    const chrome = { id: 'chrome', text: 'Agents use Chrome for web pages.', label: 'Install Localix Code for Chrome', url: 'https://code.localix.ai/chrome' }
    expect(client.frame('tips', [chrome])).toBe(true)
    expect(posted.at(-1)).toEqual({ type: 'tips', tips: [chrome] })
    client.frame('tips', [{ id: 'chrome' }])
    expect(posted.at(-1)).toEqual({ type: 'tips', tips: [] })
  })

  test('a table with no drawings is no theme', () => {
    const { client, posted } = tab()
    client.frame('icons', { exts: { md: 'markdown' } })
    expect(posted.at(-1)).toEqual({ type: 'icons', theme: null })
  })

  test('the window’s count of uncommitted changes reaches the core’s workspace', () => {
    const { client, posted } = tab()
    client.frame('begun', { folder: '/p' }, 1)
    client.frame('sources', { changes: { count: 4, folder: '/p' } })
    const ops = posted.filter((message) => message.type === 'ops').flatMap((message) => message.ops)
    expect(applyAll(EMPTY_STATE, ops).workspace.changes).toBe(4)
  })

  test('the window’s open file is offered to the page’s composer', () => {
    const { client, posted } = tab()
    expect(client.frame('editor', { path: '/p/cart.ts', lines: { start: 2, end: 5 } })).toBe(true)
    expect(posted.at(-1)).toEqual({ type: 'editor',
      editor: { path: '/p/cart.ts', label: 'cart.ts', language: '', selection: { start: 2, end: 5 } } })
  })
})
