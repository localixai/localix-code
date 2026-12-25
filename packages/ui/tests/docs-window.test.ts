/**
 * A chat's tabs as its agent's `window` tool sees them: that chat's files and terminals alone,
 * the one in front of them shown, a terminal by its tab's name; what the agent opens joins that
 * chat's tabs in front of them (a new terminal asks the daemon's list again, so its tab stays),
 * and what it closes leaves them.
 */
import { expect, test } from 'bun:test'

import type { TerminalEntry } from '@localix-code/contracts'
import { UNTOLD } from '@localix-code/contracts'

import type { FilesPort } from '../src/files/files-port.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { docsWindow } from '../src/workspace/docs-window.ts'

const kept = new Map<string, string>()
const keeping = { getItem: (key: string) => kept.get(key) ?? null, setItem: kept.set.bind(kept) }

/** No line is asked of a file here: which project's it is does not matter. */
const files = () => ({}) as FilesPort

const shell: TerminalEntry = {
  id: 't9',
  cwd: '/w/shop',
  folder: null,
  title: null,
  program: 'zsh',
  state: null,
  end: null,
  cols: 80,
  rows: 24,
  told: UNTOLD,
}

test('each chat has its own tabs; what the agent opens comes in front of them', () => {
  const docs = createDocsStore(keeping, 'docs', () => undefined)
  let relisted = 0
  const window = docsWindow({
    docs,
    files,
    terminals: () => [shell],
    relist: () => (relisted += 1),
  })
  expect(window.openFile('c1', '/w/shop/README.md', null)).toBe('f:/w/shop/README.md')
  expect(window.openTerminal('c1', 't9')).toBe('t:t9')
  expect(relisted).toBe(1)
  expect(window.tabs('c1')).toEqual([
    { key: 'f:/w/shop/README.md', kind: 'file', shown: false, detail: '/w/shop/README.md' },
    { key: 't:t9', kind: 'terminal', shown: true, detail: 'zsh' },
  ])
  expect(window.tabs('c2')).toEqual([])
  expect(window.terminalOf('c1', 't:t9')).toBe('t9')
  expect(window.terminalOf('c2', 't:t9')).toBeNull()
  expect(window.fileOf('c1', 'f:/w/shop/README.md')).toBe('/w/shop/README.md')
  window.close('c1', 't:t9')
  expect(window.tabs('c1').map((tab) => tab.key)).toEqual(['f:/w/shop/README.md'])
})

test('a device an agent opens is a tab of that chat; a choice never made is not listed', () => {
  const docs = createDocsStore(keeping, 'devices', () => undefined)
  const window = docsWindow({ docs, files, terminals: () => [], relist: () => undefined })
  expect(window.openDevice('c1', 'phone')).toBe('v:phone')
  window.openDevice('c1', null)
  expect(window.tabs('c1')).toEqual([
    { key: 'v:phone', kind: 'device', shown: false, detail: 'phone' },
  ])
  expect(window.deviceOf('c1', 'v:phone')).toBe('phone')
  expect(window.deviceOf('c2', 'v:phone')).toBeNull()
  window.close('c1', 'v:phone')
  expect(window.tabs('c1')).toEqual([])
})

test('a terminal an agent just opened keeps its tab through a listing that came before it', () => {
  const docs = createDocsStore(keeping, 'race', () => undefined)
  const window = docsWindow({ docs, files, terminals: () => [], relist: () => undefined })
  window.openTerminal('c1', 't9')
  // A listing asked before the terminal was opened, without it: the tab stays.
  docs.keepTerminals('c1', new Set(['t1']))
  expect(window.tabs('c1').map((tab) => tab.key)).toEqual(['t:t9'])
  // Listed once, it is like any other: gone from a later listing, its tab goes.
  docs.keepTerminals('c1', new Set(['t9']))
  docs.keepTerminals('c1', new Set([]))
  expect(window.tabs('c1')).toEqual([])
})
