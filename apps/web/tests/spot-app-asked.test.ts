/**
 * A question to the person before an act: only where the agent wants one, in its words, with what is really
 * pressed under them, what that is done to and the app it is in by then; an act agreed to blind is how the
 * wrong file goes to the Trash.
 */
import { afterEach, expect, test } from 'bun:test'

import type { PagePort } from '@localix-code/hands'

import type { SpotShell } from '../src/host/platform/tauri-spot.ts'
import { nothingKnown } from '../src/host/spot/app-known.ts'
import { appPage } from '../src/host/spot/app-page.ts'
import { SAFARI, shell } from './support/desk-shell.ts'

type Args = Readonly<Record<string, unknown>>

let said: string[] = []
afterEach(() => {
  said = []
})
const page = (at: SpotShell, answer: boolean): PagePort =>
  appPage(at, SAFARI, (words) => (said.push(words), Promise.resolve(answer)), nothingKnown())
const click = (ref: string) => ({ op: 'click', ref, epoch: '1' }) as const

/** The same desk, which answers some questions of its own accord. */
const but = (at: ReturnType<typeof shell>, own: (what: string, args: Args) => unknown) => {
  const { port, asked } = at
  const ask = async (desk: number, what: string, args: Args = {}) => {
    const answer = own(what, args)
    if (answer === undefined) return port.ask(desk, what, args)
    asked.push([what, args])
    if (answer instanceof Error) throw answer
    return answer
  }
  return { ...port, ask } as SpotShell
}

test('a press is an act as any other, in whatever language it is named', async () => {
  const at = shell()
  const app = page(at.port, false)
  await app.snapshot()
  await app.act(click('e2'))
  await app.act({ op: 'click', ref: 'menu:Mailbox › Erase Deleted Items', epoch: 'menu' })
  await app.keys(['Meta+Enter'], 0)
  expect(said).toEqual([])
  expect([at.of('act').length, at.of('press-command').length, at.of('keys').length]).toEqual([
    1, 1, 1,
  ])
})

test('what the agent wants asked waits, and is not done when they say no', async () => {
  const at = shell()
  const no = page(at.port, false)
  await no.snapshot()
  no.asks?.('把这封信发给安娜吗？')
  expect(no.act(click('e2'))).rejects.toThrow('the person said no')
  await Bun.sleep(0)
  expect(said).toEqual(['把这封信发给安娜吗？\nPress “Send” in Safari'])
  expect(at.of('act')).toEqual([])
  const yes = page(at.port, true)
  await yes.snapshot()
  yes.asks?.('Send it to Anna?')
  await yes.act(click('e2'))
  expect(at.of('act')).toEqual([['act', { ...click('e2'), asked: true }]])
})

test('keys, a text, a command and a place wait the same way', async () => {
  const at = shell([], ['a.txt'])
  const no = page(at.port, false)
  const asks = async (does: () => Promise<unknown>) => {
    no.asks?.('Sure?')
    expect(does()).rejects.toThrow('the person said no')
    await Bun.sleep(0)
    return said.pop()
  }
  expect(await asks(() => no.keys(['Meta+Enter'], 0))).toBe(
    'Sure?\nPress ⌘↩, “a.txt” chosen in Safari',
  )
  expect(await asks(() => no.type('Hello'))).toBe('Sure?\nType in Safari: “Hello”')
  const trash = { op: 'click', ref: 'menu:File › Move to Trash', epoch: 'menu' } as const
  expect(await asks(() => no.act(trash))).toBe(
    'Sure?\nChoose “File › Move to Trash”, “a.txt” chosen in Safari',
  )
  expect([at.of('keys'), at.of('act'), at.of('press-command')]).toEqual([[], [], []])
})

/** What a question on a file's own menu says of what is pressed, with those chosen. */
const askedOf = async (chosen: readonly string[]) => {
  const app = page(shell([], chosen).port, true)
  await app.snapshot()
  await app.act({ op: 'context', ref: 'e6', epoch: '1' })
  app.asks?.('Delete it?')
  await app.act(click('e7'))
  return said.pop()?.split('\n')[1]
}

test('a question on a file’s own menu names the file, whatever else is chosen', async () => {
  expect(await askedOf([])).toBe('Press “Move to Trash” for “note.txt” in Safari')
  expect(await askedOf(['other.txt'])).toBe('Press “Move to Trash” for “note.txt” in Safari')
  expect(await askedOf(['a', 'note.txt'])).toBe(
    'Press “Move to Trash” for “note.txt” and all 2 that are chosen in Safari',
  )
  expect(await askedOf(['a', 'b', 'c', 'note.txt'])).toBe(
    'Press “Move to Trash” for “note.txt”, with 4 items chosen in Safari',
  )
})

const EDITOR = { id: 'com.apple.TextEdit', name: 'TextEdit' }

test('once another app has come in front by an act, questions are of that one', async () => {
  const at = shell()
  const first = at.port.ask
  let brings: object = {}
  const port = {
    ...at.port,
    ask: async (desk: number, what: string, args?: Args) => ({
      ...((await first(desk, what, args)) as object),
      ...(what === 'act' ? brings : {}),
    }),
  }
  const app = page(port, true)
  await app.snapshot()
  brings = { app: EDITOR, adds: 'TextEdit has come in front by it.' }
  const opened = await app.act({ op: 'double', ref: 'e6', epoch: '1' })
  expect(opened.adds).toBe('TextEdit has come in front by it.')
  app.asks?.('Change it?')
  await app.act({ op: 'type', ref: 'e1', epoch: '1', value: 'x' })
  expect(said).toEqual(['Change it?\nChange “Name” to “x” in TextEdit'])
})

test('keys that bring another app say so', async () => {
  const at = shell()
  const came = { pressed: 1, app: EDITOR, adds: 'TextEdit has come in front by it.' }
  const app = page(
    but(at, (what) => (what === 'keys' ? came : undefined)),
    true,
  )
  expect(await app.keys(['Meta+O'], 0)).toBe(1)
  expect(app.came?.()).toBe('TextEdit has come in front by it.')
})

test('a menu shuts for the question about its command, and is opened again for it', async () => {
  const at = shell()
  const first = at.port.ask
  let isShut = false
  const ask = (desk: number, what: string, args: Args = {}) => {
    const came = first(desk, what, args)
    if (what === 'shut') isShut = true
    if (args['op'] === 'context') isShut = false
    if (what === 'act' && args['ref'] === 'e7' && isShut)
      return Promise.reject(new Error('stale: the control is gone'))
    // One that is shut has no commands to find.
    return what === 'outline' && isShut
      ? came.then((seen) => ({ ...(seen as object), elements: [] }))
      : came
  }
  const app = page({ ...at.port, ask }, true)
  await app.snapshot()
  await app.act({ op: 'context', ref: 'e6', epoch: '1' })
  app.asks?.('Delete it?')
  await app.act(click('e7'))
  const acts = at.of('act').map(([, args]) => args as Args)
  expect(acts.map(({ op, ref, quiet }) => [op, ref, quiet])).toEqual([
    ['context', 'e6', undefined],
    ['click', 'e7', undefined],
    ['context', 'e6', false],
    ['click', 'e7', undefined],
  ])
  expect(at.of('shut')).toHaveLength(1)
})

const tells = (what: string, { op, asked }: Args) => {
  if (what !== 'act' || asked === true) return undefined
  return new Error(op === 'drag' ? 'ask: it goes to the Trash' : 'called: Delete Conversation')
}

test('what the desk tells of first, the Trash or a choice’s whole name, is then done as meant', async () => {
  const at = shell()
  const app = page(but(at, tells), false)
  await app.snapshot()
  await app.act({ op: 'drag', ref: 'e6', epoch: '1', value: 'e10' })
  await app.act({ op: 'select', ref: 'e3', epoch: '1', value: 'Conversation' })
  expect(said).toEqual([])
  const done = at.of('act').map(([, args]) => args as Args)
  expect(done.filter(({ asked }) => asked === true).map(({ value }) => value)).toEqual([
    'e10',
    'Delete Conversation',
  ])
})

test('what is chosen is still the same once they have answered', async () => {
  const at = shell()
  let names = ['a.txt']
  const port = but(at, (what) =>
    what === 'chosen'
      ? { names: names.slice(0, 3), count: names.length, mark: names.join('/') }
      : undefined,
  )
  const app = appPage(
    port,
    SAFARI,
    (words) => (said.push(words), (names = ['b.txt']), Promise.resolve(true)),
    nothingKnown(),
  )
  app.asks?.('Delete it?')
  const trash = { op: 'click', ref: 'menu:File › Move to Trash', epoch: 'menu' } as const
  expect(app.act(trash)).rejects.toThrow('stale: what is chosen')
  names = ['a.txt']
  expect(app.keys(['Meta+Backspace'], 0)).rejects.toThrow('stale: what is chosen')
  await Bun.sleep(0)
  expect([at.of('press-command'), at.of('keys')]).toEqual([[], []])
})

test('of several that are chosen as many are named as there is room for, and another fourth is another choice', async () => {
  const at = shell()
  let names = ['a', 'b', 'c', 'd']
  const port = but(at, (what) =>
    what === 'chosen'
      ? { names: names.slice(0, 3), count: names.length, mark: names.join('/') }
      : undefined,
  )
  const app = appPage(
    port,
    SAFARI,
    (words) => (said.push(words), (names = ['a', 'b', 'c', 'e']), Promise.resolve(true)),
    nothingKnown(),
  )
  app.asks?.('Delete them?')
  const trash = { op: 'click', ref: 'menu:File › Move to Trash', epoch: 'menu' } as const
  expect(app.act(trash)).rejects.toThrow('stale: what is chosen')
  await Bun.sleep(0)
  expect(said).toEqual([
    'Delete them?\nChoose “File › Move to Trash”, “a”, “b”, “c” and 1 more chosen in Safari',
  ])
  expect(at.of('press-command')).toEqual([])
})

test('a text is asked about with all its lines, and one that is too long by how much more there is', async () => {
  const at = shell()
  const app = page(at.port, true)
  app.asks?.('Write it?')
  await app.type('Dear Anna,\nsee you.\nAda')
  app.asks?.('Write it?')
  await app.type('x'.repeat(700))
  expect(said).toEqual([
    'Write it?\nType in Safari: “Dear Anna,\nsee you.\nAda”',
    `Write it?\nType in Safari: “${'x'.repeat(599)}…” and 101 characters more`,
  ])
})

test('a form is asked about whole, and once', async () => {
  const at = shell()
  const app = page(at.port, true)
  await app.snapshot()
  app.asks?.('Fill it in?', '“Name”: “Ada”, “City”: “Patras”')
  await app.act({ op: 'type', ref: 'e1', epoch: '1', value: 'Ada' })
  app.asks?.(null)
  await app.act({ op: 'type', ref: 'e1', epoch: '1', value: 'Patras' })
  expect(said).toEqual(['Fill it in?\nFill in the form in Safari: “Name”: “Ada”, “City”: “Patras”'])
})
