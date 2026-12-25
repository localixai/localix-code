/**
 * The window's own pages in a chat's `window` tool, as a host's hands give them: one tool and one
 * schema with the browser's kind and fields joined, the pages listed after the files and
 * terminals, each action reaching the hands by what it names (a browser, an address, a page's
 * tab, the page last used, `steps`, `guide`), the rest left to the terminals and files; with
 * Agent access off the pages are out of reach too.
 */
import { describe, expect, test } from 'bun:test'

import type { WindowDocs, WindowHands, WindowTab } from '../src/index.ts'
import { daemonWindow, standIn } from '../src/index.ts'

type Input = Readonly<Record<string, unknown>>

const NO_DOCS: WindowDocs = {
  tabs: () => [{ key: 't:9', kind: 'terminal', shown: false, detail: 'zsh' }],
  terminalOf: (_chat, key) => (key === 't:9' ? '9' : null),
  fileOf: () => null,
  openFile: (_chat, path) => `f:${path}`,
  openTerminal: (_chat, id) => `t:${id}`,
  deviceOf: () => null,
  openDevice: (_chat, id) => `v:${id ?? ''}`,
  close: () => undefined,
}

/** Hands that say what they were asked, with one page `p:a` once opened. */
function hands(chat: string, heard: string[]): WindowHands {
  let open = false
  const said =
    (action: string) =>
    async (input: Input): Promise<string> => {
      heard.push(`${chat} ${action} ${JSON.stringify(input)}`)
      if (action === 'open') open = true
      return `${action} done`
    }
  return {
    kinds: ['browser'],
    description: 'Pages too.',
    fields: { click: { type: 'string', description: 'browser: a ref.' } },
    owns: (key) => (key === null ? open : key.startsWith('p:')),
    tabs: (): WindowTab[] =>
      open
        ? [{ key: 'p:a', kind: 'browser, internal', shown: true, detail: 'Shop — shop.test' }]
        : [],
    acts: Object.fromEntries(
      ['open', 'interact', 'screenshot', 'close', 'steps', 'guide'].map((a) => [a, said(a)]),
    ),
  }
}

function rig(allowed = true) {
  const heard: string[] = []
  const request = standIn(async (method) =>
    method === '_ai.localix/terminals/text' ? { text: '$' } : {},
  )
  const tools = daemonWindow({
    request,
    docs: NO_DOCS,
    folder: () => '/w',
    allowed: () => allowed,
    hands: (chat) => hands(chat, heard),
  })
  const call = (input: Input) => tools('c1').call('window', input)
  return { heard, call, tools }
}

describe("a chat's window with the window's own pages", () => {
  test('one tool: the browser is a kind of it, with its fields and words', () => {
    const [info] = rig().tools('c1').list()
    const schema = JSON.stringify(info?.inputSchema)
    expect(schema).toContain('"browser"')
    expect(schema).toContain('"click"')
    expect(schema).toContain('"steps"')
    expect(info?.description).toContain('Pages too.')
  })

  test('an address or a browser opens a page; a command still opens a terminal', async () => {
    const { heard, call } = rig()
    expect((await call({ action: 'open', url: 'shop.test' })).text).toBe('open done')
    expect((await call({ action: 'open', kind: 'browser' })).text).toBe('open done')
    await call({ action: 'open', command: 'ls' })
    expect(heard.filter((line) => line.includes(' open '))).toHaveLength(2)
  })

  test("a page's tab is acted in by the hands; a terminal's by the window", async () => {
    const { heard, call } = rig()
    await call({ action: 'open', url: 'shop.test' })
    expect((await call({ action: 'interact', tab: 'p:a', click: 'e3' })).text).toBe('interact done')
    expect((await call({ action: 'interact', click: 'e4' })).text).toBe('interact done')
    expect((await call({ action: 'screenshot', tab: 'p:a' })).text).toBe('screenshot done')
    expect((await call({ action: 'close', tab: 'p:a' })).text).toBe('close done')
    const typed = await call({ action: 'interact', tab: 't:9', input: 'ls\n' })
    expect(typed.text).toContain('t:9: typed')
    expect(heard).toHaveLength(5)
  })

  test('steps and guide are the hands’ own', async () => {
    const { call } = rig()
    expect((await call({ action: 'steps', steps: ['click e1'] })).text).toBe('steps done')
    expect((await call({ action: 'guide' })).text).toBe('guide done')
  })

  test('the listing says the pages after the files and terminals', async () => {
    const { call } = rig()
    await call({ action: 'open', url: 'shop.test' })
    const listed = (await call({ action: 'list' })).text
    expect(listed).toContain('t:9 (terminal): zsh')
    expect(listed).toContain('p:a (browser, internal) [shown]: Shop — shop.test')
    expect(listed.indexOf('t:9')).toBeLessThan(listed.indexOf('p:a'))
  })

  test('with Agent access off no page is reached', async () => {
    const { heard, call } = rig(false)
    const out = await call({ action: 'open', url: 'shop.test' })
    expect(out.isError).toBe(true)
    expect(heard).toEqual([])
  })
})
