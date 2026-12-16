/**
 * The `window` tool over a host's port: its schema holds what the host offers and nothing else,
 * `list` says the window's state then its tabs and later only what changed, and an action the
 * host does not have is refused with the ones it has.
 */
import { describe, expect, test } from 'bun:test'

import type { WorkspaceView } from '@localix-code/contracts'
import { strangers } from '@localix-code/contracts'
import type { WindowHost, WindowTab } from '../src/index.ts'
import { gitWords, Listings, windowTool, workspaceEntries } from '../src/index.ts'

const view: WorkspaceView = {
  folders: [{ name: 'shop', path: '/w/shop' }],
  problems: { errors: 1, warnings: 2 },
  changes: 4,
  git: { branch: 'main', head: 'abc1234', ahead: 2, behind: 0, added: null, removed: null },
  gitKnown: true,
}

function host(tabs: WindowTab[]): WindowHost {
  return {
    kinds: ['terminal', 'file'],
    description: 'The window.',
    state: () => workspaceEntries(view),
    tabs: () => tabs,
    acts: { open: async (input) => `opened ${String(input['path'])}` },
  }
}

interface Schema {
  readonly properties: Readonly<Record<string, { readonly enum?: readonly string[] }>>
}

describe('the window tool', () => {
  test('its schema offers the host actions and kinds, and no field of a kind it lacks', () => {
    const schema = windowTool(host([])).info.inputSchema as Schema
    expect(schema.properties['action']?.enum).toEqual(['list', 'open'])
    expect(schema.properties['kind']?.enum).toEqual(['terminal', 'file'])
    expect(schema.properties['path']).toBeDefined()
    expect(schema.properties['command']).toBeDefined()
    expect(schema.properties['url']).toBeUndefined()
    expect(strangers({ actions: ['list', 'fly'], kinds: ['file', 'car'] })).toEqual(['fly', 'car'])
  })

  test('the host’s own fields join the schema beside the shared ones', () => {
    const page = { type: 'string', description: 'A control of the page, by its ref' }
    const schema = windowTool({ ...host([]), fields: { click: page } }).info.inputSchema as Schema
    expect(schema.properties['click'] as object).toEqual(page)
    expect(schema.properties['action']?.enum).toEqual(['list', 'open'])
  })

  test('list says the window, then the tabs; again with its version, only what changed', async () => {
    const tabs: WindowTab[] = [{ key: 'f1', kind: 'file', shown: true, detail: 'src/cart.ts' }]
    const tool = windowTool(host(tabs))
    const first = await tool.call({ action: 'list' })
    expect(first.text).toBe(
      [
        'Window:',
        'project: shop (/w/shop)',
        'git: on main, 2 ahead, 4 files uncommitted',
        'problems: 1 error, 2 warnings',
        'Open:',
        'f1 (file) [shown]: src/cart.ts',
        'Version 1.',
      ].join('\n'),
    )
    expect((await tool.call({ action: 'list', since: 1 })).text).toBe(
      'Nothing changed since version 1.',
    )
    tabs.pop()
    expect((await tool.call({ action: 'list', since: 1 })).text).toBe(
      'Since version 1, now 2:\nNo tabs are open for you yet: `open` puts one beside this chat.\nClosed: f1',
    )
  })

  test('an action the host lacks is refused, and one that throws is a tool error', async () => {
    const tool = windowTool({
      ...host([]),
      acts: { close: async () => Promise.reject(new Error('no such tab')) },
    })
    expect(await tool.call({ action: 'screenshot' })).toEqual({
      text: '`action` is one of list, close; nothing was done.',
      isError: true,
    })
    expect(await tool.call({ action: 'close', tab: 't9' })).toEqual({
      text: 'no such tab',
      isError: true,
    })
  })
})

describe('the window state', () => {
  test('git is worded as the app words its own', () => {
    expect(gitWords(null, 0)).toBe('not a repository')
    const detached = {
      branch: null,
      head: '0123456789',
      ahead: 0,
      behind: 1,
      added: null,
      removed: null,
    }
    expect(gitWords(detached, 1)).toBe('detached at 0123456, 1 behind, 1 file uncommitted')
    expect(gitWords({ ...detached, head: '' }, 0)).toBe(
      'no commit yet, 1 behind, nothing uncommitted',
    )
  })

  test('a listing kept for many callers forgets them all past its limit', () => {
    const listings = new Listings()
    for (let n = 0; n < 300; n += 1) listings.answer(`c${n}`, [], null)
    expect(listings.answer('c0', [], 1)).toBe('\nVersion 1.')
  })
})
