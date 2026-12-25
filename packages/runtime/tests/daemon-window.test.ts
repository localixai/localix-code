/**
 * The `window` tool a chat's agent reaches in a host whose terminals are localixd's: it lists that
 * chat's tabs alone, opens a terminal in the chat's own folder with its command typed and the daemon's wait
 * for it, types into one and reads its screen, closes one (ending its program), shows and reads a
 * file; and with Agent access off it refuses every call, saying why.
 */
import { describe, expect, test } from 'bun:test'

import type { DaemonWindowParts, WindowDocs, WindowTab } from '../src/index.ts'
import { daemonWindow, standIn } from '../src/index.ts'

interface Asked {
  readonly method: string
  readonly params: Record<string, unknown>
}

/** Each chat's folder; a chat not here has no row. */
const FOLDERS: Readonly<Record<string, string>> = { c1: '/w/shop', c2: '/w/other' }

/** A daemon of one terminal `t9` whose screen says `screen`, and a host's tabs per chat. */
function rig(
  allowed = true,
  picture?: DaemonWindowParts['picture'],
  screens: (method: string) => unknown = () => undefined,
) {
  const asked: Asked[] = []
  const request = standIn(async (method, params) => {
    asked.push({ method, params: params as Record<string, unknown> })
    const answers: Record<string, unknown> = {
      '_ai.localix/terminals/open': { terminalId: 't9' },
      '_ai.localix/terminals/input': {},
      '_ai.localix/terminals/wait': { met: true },
      '_ai.localix/terminals/text': { text: '$ npm test\n12 passed' },
      '_ai.localix/terminals/close': {},
      '_ai.localix/files/read': {
        text: 'hello',
        size: 5,
        hash: 'h',
        modified: 0,
        binary: false,
        tooLarge: false,
      },
    }
    return answers[method] ?? screens(method)
  })
  const tabs = new Map<string, WindowTab[]>()
  const lines: number[] = []
  const add = (chat: string, tab: WindowTab): string => {
    tabs.set(chat, [...(tabs.get(chat) ?? []), tab])
    return tab.key
  }
  const docs: WindowDocs = {
    tabs: (chat) => tabs.get(chat) ?? [],
    terminalOf: (chat, key) =>
      tabs.get(chat)?.some((tab) => tab.key === key && tab.kind === 'terminal')
        ? key.slice(2)
        : null,
    fileOf: (chat, key) =>
      tabs.get(chat)?.some((tab) => tab.key === key && tab.kind === 'file') ? key.slice(2) : null,
    openFile: (chat, path, line) => {
      if (line !== null) lines.push(line)
      return add(chat, { key: `f:${path}`, kind: 'file', shown: true, detail: path })
    },
    openTerminal: (chat, id) =>
      add(chat, { key: `t:${id}`, kind: 'terminal', shown: true, detail: 'zsh' }),
    deviceOf: (chat, key) =>
      tabs.get(chat)?.some((tab) => tab.key === key && tab.kind === 'device') ? key.slice(2) : null,
    openDevice: (chat, id) =>
      add(chat, { key: `v:${id ?? ''}`, kind: 'device', shown: true, detail: id ?? '' }),
    close: (chat, key) =>
      void tabs.set(
        chat,
        (tabs.get(chat) ?? []).filter((t) => t.key !== key),
      ),
  }
  const tools = daemonWindow({
    request,
    docs,
    folder: (chat) => FOLDERS[chat] ?? null,
    allowed: () => allowed,
    ...(picture === undefined ? {} : { picture }),
  })
  const call = (chat: string, input: Record<string, unknown>) => tools(chat).call('window', input)
  return { asked, call, tabs, tools, lines }
}

describe('a chat’s window', () => {
  test('a terminal opens in the chat’s folder, its command typed and waited on by the daemon', async () => {
    const { asked, call } = rig()
    const out = await call('c1', { action: 'open', command: 'npm test', wait_for: 'passed' })
    expect(out.isError).toBe(false)
    expect(out.text).toContain('t:t9 (terminal): typed')
    expect(out.text).toContain('12 passed')
    expect(asked.map((each) => each.method)).toEqual([
      '_ai.localix/terminals/open',
      '_ai.localix/terminals/wait',
      '_ai.localix/terminals/input',
      '_ai.localix/terminals/wait',
      '_ai.localix/terminals/text',
    ])
    expect(asked[0]?.params).toMatchObject({ source: { kind: 'shell' }, cwd: '/w/shop' })
    expect(asked[1]?.params['for']).toEqual({ kind: 'prompt' })
    expect(asked[2]?.params['events']).toEqual([{ type: 'text', text: 'npm test\r' }])
    expect(asked[3]?.params['for']).toEqual({ kind: 'text', text: 'passed' })
  })

  test('each chat lists and reaches its own tabs alone', async () => {
    const { call } = rig()
    await call('c1', { action: 'open', kind: 'terminal' })
    expect((await call('c1', { action: 'list' })).text).toContain('t:t9 (terminal)')
    expect((await call('c2', { action: 'list' })).text).not.toContain('t:t9')
    const other = await call('c2', { action: 'interact', tab: 't:t9', input: 'ls\n' })
    expect(other.isError).toBe(true)
  })

  test('typing waits for the output to settle after it, and gives back the screen', async () => {
    const { asked, call } = rig()
    await call('c1', { action: 'open' })
    const out = await call('c1', { action: 'interact', tab: 't:t9', input: 'ls\n' })
    expect(out.text).toContain('12 passed')
    expect(asked.find((each) => each.method.endsWith('/wait'))?.params['for']).toEqual({
      kind: 'settled',
      afterInput: true,
    })
  })

  test('closing a terminal ends its program; a file is shown and read as text', async () => {
    const { asked, call, tabs, lines } = rig()
    await call('c1', { action: 'open' })
    expect((await call('c1', { action: 'close', tab: 't:t9' })).text).toBe('closed t:t9')
    expect(asked.at(-1)?.method).toBe('_ai.localix/terminals/close')
    const opened = await call('c1', { action: 'open', path: '/w/shop/README.md', line: 12 })
    expect(opened.text).toBe('f:/w/shop/README.md (file): /w/shop/README.md, line 12 in sight')
    expect(lines).toEqual([12])
    expect(tabs.get('c1')?.map((tab) => tab.key)).toEqual(['f:/w/shop/README.md'])
    const read = await call('c1', { action: 'screenshot', tab: 'f:/w/shop/README.md' })
    expect(read.text).toContain('hello')
  })

  test('opening a browser without internal pages returns an actionable error', async () => {
    const { call } = rig()
    const out = await call('c1', { action: 'open', kind: 'browser', url: 'https://example.com' })
    expect(out.isError).toBe(true)
    expect(out.text).toContain('Localix Code desktop app')
    expect(out.text).toContain('Allow Agents to Use Chrome')
    const byUrl = await call('c1', { action: 'open', url: 'https://example.com' })
    expect(byUrl.isError).toBe(true)
    expect(byUrl.text).toContain('Localix Code desktop app')
  })
})

describe('the folder of a chat, whichever project the window shows', () => {
  test.each([
    ['c1', undefined, '/w/shop'],
    ['c2', undefined, '/w/other'],
    ['c2', 'packages/ui', '/w/other/packages/ui'],
    ['c2', '.', '/w/other'],
    ['c2', './site', '/w/other/site'],
    ['c2', '../shop', '/w/shop'],
    ['c2', '/tmp', '/tmp'],
    ['c2', 'C:\\work', 'C:\\work'],
    ['unknown', '/tmp', '/tmp'],
  ])('chat %s with workdir %p starts its terminal in %s', async (chat, workdir, cwd) => {
    const { asked, call } = rig()
    const out = await call(chat, { action: 'open', kind: 'terminal', workdir })
    expect(out.isError).toBe(false)
    expect(asked[0]?.params['cwd']).toBe(cwd)
  })

  test.each([undefined, 'packages/ui'])(
    'a chat whose folder is not known, with workdir %p, is asked for one',
    async (workdir) => {
      const { asked, call } = rig()
      const out = await call('unknown', { action: 'open', kind: 'terminal', workdir })
      expect(out.isError).toBe(true)
      expect(out.text).toContain('`workdir`')
      expect(asked).toEqual([])
    },
  )

  test('a file is read in the chat’s own folder', async () => {
    const { asked, call } = rig()
    await call('c2', { action: 'open', path: '/w/other/a.md' })
    const read = await call('c2', { action: 'screenshot', tab: 'f:/w/other/a.md' })
    expect(read.text).toContain('hello')
    expect(asked[0]?.params).toMatchObject({ root: '/w/other', path: 'a.md' })
  })
})

test('with Agent access off every call is refused, saying why', async () => {
  const { asked, call } = rig(false)
  const out = await call('c1', { action: 'open', command: 'rm -rf /' })
  expect(out.isError).toBe(true)
  expect(out.text).toContain('Agent access off')
  expect(asked).toEqual([])
})

test('a chat that asks what it has while Agent access is off is given nothing', () => {
  const { tools } = rig(false)
  expect(tools('c1').list()).toEqual([])
  expect(
    rig(true)
      .tools('c1')
      .list()
      .map((tool) => tool.name),
  ).toEqual(['window'])
})

const opened = async (call: ReturnType<typeof rig>['call']): Promise<void> => {
  await call('c1', { action: 'open', kind: 'terminal' })
}

describe('a terminal’s screenshot: a picture with its screen as text, or the text alone', () => {
  test('a picture of the terminal as drawn, with its screen as text below', async () => {
    const asked: string[] = []
    const { call } = rig(true, async (id) => {
      asked.push(id)
      return { data: 'AAAA', mimeType: 'image/jpeg' }
    })
    await opened(call)
    const out = await call('c1', { action: 'screenshot', tab: 't:t9' })
    expect(asked).toEqual(['t9'])
    expect(out.images).toEqual([{ data: 'AAAA', mimeType: 'image/jpeg' }])
    expect(out.text).toStartWith('A picture of the terminal; its screen as text is below.')
    expect(out.text).toContain('12 passed')
  })

  test('a terminal not drawn now, or a host that draws none, is read as text', async () => {
    for (const picture of [async () => null, undefined]) {
      const { call } = rig(true, picture)
      await opened(call)
      const out = await call('c1', { action: 'screenshot', tab: 't:t9' })
      expect(out.images).toBeUndefined()
      expect(out.text).toStartWith('A terminal is read as text: its screen is below.')
      expect(out.text).toContain('12 passed')
    }
  })
})

const device = (name: string, os: string, state: string) => ({ id: name, name, os, state })
const listed = (...devices: readonly unknown[]) => ({ devices, twin: 'here' })
const screens =
  (list: unknown) =>
  (method: string): unknown =>
    method.endsWith('screens/list') ? list : {}

describe('a device beside the chat', () => {
  test('one that runs is shown at once, by its name or by what it is', async () => {
    const list = listed(device('phone2', 'ios', 'running'), device('droid', 'android', 'stopped'))
    for (const input of [{ kind: 'device', device: 'phone2' }, { device: 'iPhone' }]) {
      const { asked, call } = rig(true, undefined, screens(list))
      const out = await call('c1', { action: 'open', ...input })
      expect(out).toMatchObject({ isError: false })
      expect(out.text).toStartWith('v:phone2 (device): phone2, ios; its live screen is in the tab.')
      expect(out.text).toContain('twin screenshot phone2')
      expect(asked.map((each) => each.method)).toEqual(['_ai.localix/screens/list'])
      expect((await call('c1', { action: 'list' })).text).toContain('v:phone2 (device) [shown]')
    }
  })

  test('a stopped one is shown and started', async () => {
    const { asked, call } = rig(true, undefined, screens(listed(device('a', 'linux', 'stopped'))))
    const out = await call('c1', { action: 'open', kind: 'device' })
    expect(out.text).toContain('it was started')
    expect(asked.at(-1)).toEqual({ method: '_ai.localix/screens/start', params: { id: 'a' } })
  })

  test('asked of many with no name, or of none there, says which there are', async () => {
    const list = listed(device('a', 'ios', 'running'), device('b', 'android', 'running'))
    const { call, tabs } = rig(true, undefined, screens(list))
    const which = await call('c1', { action: 'open', kind: 'device' })
    expect(which).toMatchObject({ isError: true })
    expect(which.text).toContain('a (ios, running), b (android, running)')
    const none = await call('c1', { action: 'open', device: 'c' })
    expect(none.text).toContain('no one device is c')
    expect(tabs.get('c1')).toBeUndefined()
  })

  test('with none to open, the tab that has something to do about it is shown', async () => {
    const missing = rig(true, undefined, screens({ devices: [], twin: 'missing' }))
    expect(await missing.call('c1', { action: 'open', kind: 'device' })).toMatchObject({
      isError: true,
    })
    expect(missing.tabs.get('c1')?.map((tab) => tab.key)).toEqual(['v:'])
    const never = rig(true, undefined, screens({ devices: [], twin: 'unavailable' }))
    const out = await never.call('c1', { action: 'open', kind: 'device' })
    expect(out.text).toContain('Apple silicon')
    expect(never.tabs.get('c1')).toBeUndefined()
    const bare = rig(true, undefined, screens(listed()))
    expect((await bare.call('c1', { action: 'open', kind: 'device' })).text).toContain(
      'no device on this computer yet',
    )
  })

  test('its tab is closed here, and touched by twin alone', async () => {
    const { call, tabs } = rig(true, undefined, screens(listed(device('a', 'ios', 'running'))))
    await call('c1', { action: 'open', device: 'a' })
    for (const action of ['interact', 'screenshot']) {
      const out = await call('c1', { action, tab: 'v:a', input: 'x' })
      expect(out).toMatchObject({ isError: true })
      expect(out.text).toContain('twin screenshot a')
    }
    expect((await call('c1', { action: 'close', tab: 'v:a' })).text).toBe('closed v:a')
    expect(tabs.get('c1')).toEqual([])
  })
})
