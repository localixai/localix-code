/** What the plugin keeps between openings (`plugin/kept.ts`): a part a key, so two windows of it and
 *  a draft too large undo nothing else; what an older version kept as one value is still read. */
import type { Kept as Stored } from '../src/bridge.ts'
import { beforeEach, expect, test } from 'bun:test'

/** The module's own calls, given here: its file is the plugin's program, typed by Figma's globals. */
interface Kept {
  readonly kept: () => Promise<Stored>
  readonly keep: (change: Partial<Stored>) => Promise<unknown>
}

const stored = new Map<string, unknown>()
const said: string[] = []
let full = false
Object.assign(globalThis, {
  figma: {
    clientStorage: {
      getAsync: async (key: string) => stored.get(key),
      setAsync: async (key: string, value: unknown) => {
        if (full && key === 'page') throw new Error('over 5 MB')
        stored.set(key, value)
      },
      deleteAsync: async (key: string) => void stored.delete(key),
    },
    notify: (text: string) => said.push(text),
  },
})

/** An opening of the plugin: the module anew. */
let openings = 0
const opening = async (): Promise<Kept> => {
  openings += 1
  const file = `../src/plugin/kept.ts?${String(openings)}`
  return (await import(file)) as Kept
}
const pairing = (machine: string) => ({ machine }) as never

beforeEach(() => {
  stored.clear()
  said.length = 0
  full = false
})

test('what was kept as one value is read, each part until it has its own', async () => {
  stored.set('kept', { pairing: pairing('old'), folder: '/w', page: null })
  const one = await opening()
  expect(await one.kept()).toMatchObject({ pairing: { machine: 'old' }, folder: '/w' })
  await one.keep({ folder: '/x' })
  expect(await (await opening()).kept()).toMatchObject({
    pairing: { machine: 'old' },
    folder: '/x',
  })
})

test('two windows of the plugin undo nothing of each other', async () => {
  const [one, other] = [await opening(), await opening()]
  await Promise.all([one.kept(), other.kept()])
  await one.keep({ pairing: pairing('new') })
  await other.keep({ folder: '/w' })
  expect(await (await opening()).kept()).toMatchObject({
    pairing: { machine: 'new' },
    folder: '/w',
  })
})

test('a draft too large to keep loses only itself', async () => {
  const one = await opening()
  full = true
  await one.keep({ page: { drafts: 'x' } })
  await one.keep({ folder: '/w' })
  expect(said).toHaveLength(1)
  expect(await (await opening()).kept()).toMatchObject({ folder: '/w', page: null })
})

test('a pairing taken back stays so', async () => {
  stored.set('kept', { pairing: pairing('former'), folder: null, page: null })
  await (await opening()).keep({ pairing: null })
  expect((await (await opening()).kept()).pairing).toBeNull()
  expect(JSON.stringify([...stored])).not.toContain('former')
})
