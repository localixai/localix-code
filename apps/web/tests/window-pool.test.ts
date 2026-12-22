/**
 * The windows a page keeps warm (`window-pool.ts`): six projects of a machine and three machines
 * are held, and what the person typed in a file and did not save outlives both limits, so opening
 * the project again gives the text back (docs/windows.md, a file's unsaved text). A machine let go
 * ends its connection, and the one in use is never let go for another read quietly beside it.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { NO_PLACE } from '@localix-code/contracts'
import { stopRoute } from '@localix-code/ui'

// The drafts as the editor reaches them: by the project's files port.
import { draftOf, draftsOf } from '../../../packages/ui/src/editor/drafts.ts'
import type { MachineWindow } from '../src/host/machine-window.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import { Machines } from '../src/host/machines.ts'
import { WarmWindowPool } from '../src/host/window-pool.ts'
import { memoryPort } from '../src/host/window-route.ts'
import { fakeDaemon } from './support/daemon.ts'

const saved = new Map<string, unknown>()
const pools: WarmWindowPool[] = []

beforeEach(() => {
  const kept = new Map<string, string>()
  const stand = {
    requestAnimationFrame: (run: () => void) => (run(), 0),
    document: { title: '' },
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  }
  for (const [name, value] of Object.entries(stand)) {
    saved.set(name, Reflect.get(globalThis, name))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
})

afterEach(() => {
  for (const pool of pools.splice(0)) pool.dispose()
  stopRoute()
  for (const [name, value] of saved)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
})

const FILE = { size: 4, modified: 1, tooLarge: false, binary: false }

/** Lets the event loop turn until `held` holds, two hundred turns at most. */
async function turned(held: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !held(); turn += 1) await Bun.sleep(0)
}

/** A page over machines that each hold one text on the disk in every file, joined to the page's
 *  machines where it has a `hub`. */
function page(hub?: { readonly machines: Machines; readonly scope: null }) {
  const pool = new WarmWindowPool()
  pools.push(pool)
  const writes: string[] = []
  const ended: string[] = []
  /** Reads `id` quietly, as the sheet of where the person works does. */
  const peek = (id: string) => {
    const at = { id, name: id, folder: '', kept: `k.${id}`, closed: true }
    const connect = async () => ({
      start: () => undefined,
      send: () => undefined,
      close: () => void ended.push(id),
    })
    const deps = { at, connect, acts: null, quiet: true as const, ...(hub ? { hub } : {}) }
    return pool.peek(id, hub, () => machineWindow(deps))
  }
  const open = async (id: string, folder: string): Promise<MachineWindow> => {
    const at = { id, name: id, folder, kept: `k.${id}`, closed: false }
    const route = { first: { ...NO_PLACE, machine: id }, named: false }
    const port = memoryPort()
    const daemon = fakeDaemon((method) => {
      if (method === '_ai.localix/files/read') return { text: 'disk', hash: 'h0', ...FILE }
      if (method !== '_ai.localix/files/write') return undefined
      writes.push(id)
      return { hash: 'h1', ...FILE }
    })
    let made = false
    const window = pool.acquire({
      at,
      route,
      port,
      windowName: null,
      hub,
      create: () => {
        made = true
        const { connect } = daemon
        const joined = hub ? { hub } : {}
        const deps = { at, route: { ...route, port }, connect, acts: null, ...joined }
        return machineWindow(deps)
      },
    })
    await turned(() => !made || daemon.called.includes('session/list'))
    return window
  }
  return { pool, open, peek, writes, ended }
}

/** The person opens `notes.md` of the project shown and types over it. */
async function typed(window: MachineWindow, text: string): Promise<void> {
  const drafts = draftsOf(window.readers.files)
  await drafts.open('notes.md')
  drafts.type('notes.md', text)
  expect(draftOf(drafts.get('notes.md'))?.text).toBe(text)
}

/** What `notes.md` shows when it is opened in the project shown. */
async function shown(window: MachineWindow): Promise<string | undefined> {
  const drafts = draftsOf(window.readers.files)
  await drafts.open('notes.md')
  return draftOf(drafts.get('notes.md'))?.text
}

test('text typed in a file and not saved is there after six other projects were opened', async () => {
  const { open } = page()
  await typed(await open('m1', '/w/first'), 'mine')
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) await open('m1', `/w/${name}`)
  // The same file of another project is its own.
  expect(await shown(await open('m1', '/w/f'))).toBe('disk')
  expect(await shown(await open('m1', '/w/first'))).toBe('mine')
})

test('text typed in a file and not saved is there after three other machines were opened', async () => {
  const { open, writes } = page()
  await typed(await open('m1', '/w/first'), 'mine')
  for (const id of ['m2', 'm3', 'm4']) await open(id, '/w/first')
  expect(await shown(await open('m4', '/w/first'))).toBe('disk')
  const back = await open('m1', '/w/first')
  expect(await shown(back)).toBe('mine')
  // It is saved through the connection made anew.
  const drafts = draftsOf(back.readers.files)
  await drafts.save('notes.md')
  expect(writes).toEqual(['m1'])
  expect(drafts.dirty('notes.md')).toBe(false)
})

for (const [named, hub] of [
  ['by itself', undefined],
  ['held among the page’s machines', { machines: new Machines(), scope: null }],
] as const)
  test(`a machine ${named} let go ends its connection, the one in use never`, async () => {
    const { pool, open, peek, ended } = page(hub)
    const used = await open('m1', '/w/first')
    const read = peek('m2')
    peek('m3')
    expect(peek('m2')).toBe(read)
    await Bun.sleep(0)
    peek('m4')
    await turned(() => ended.length > 0)
    expect(ended).toEqual(['m2'])
    expect(await open('m1', '/w/first')).toBe(used)
    await Bun.sleep(0)
    pool.dispose()
    await turned(() => ended.length > 2)
    expect(ended.toSorted()).toEqual(['m2', 'm3', 'm4'])
  })
