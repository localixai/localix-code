/**
 * An agent's call to an app goes from Localix Code's window to the page of the window over other apps and its
 * answer back; the questions that page's hands put stand in both; and an app opened in the chat the person is
 * at takes the chat along, once in a turn.
 */
import { expect, test } from 'bun:test'

import { setWing } from '@localix-code/ui'
import type { HandsAskTold, PageStore, WingPlace } from '@localix-code/ui'
import { setPreference } from '@localix-code/ui/catalog'

import type { AppCall } from '../src/host/spot/app-line.ts'
import { appsAsked, appsDone, wingShows } from '../src/host/spot/app-line.ts'
import { appTools, opensApp } from '../src/host/spot/app-tool.ts'
import { channels } from '../../../packages/ui/tests/support/channel.ts'

const CALL: AppCall = { chat: 'c1', folder: '/w/shop', seen: true, input: { program: 'look()' } }
const ASK: HandsAskTold = { chat: 'c1', words: 'Press “Send” in Mail?', yes: 'Press' }

test('a call is done over there and its answer comes back, a failure as words', async () => {
  const channel = channels()
  const [code, card] = [channel(), channel()]
  const calls: AppCall[] = []
  let ended = 0
  const answers = [Promise.resolve({ text: 'Mail', isError: false }), Promise.reject('no Mail')]
  appsDone(
    {
      tool: (what) => {
        calls.push(what)
        const tool = { info: { name: 'app' } as never, call: () => answers.shift() as never }
        return { tool, ends: () => void (ended += 1) }
      },
      asks: () => [],
      word: () => undefined,
      shown: () => [],
    },
    card,
  )
  const line = appsAsked(() => undefined, code)
  expect(await line.call(CALL)).toEqual({ text: 'Mail', isError: false })
  expect(await line.call(CALL)).toEqual({ text: 'no Mail', isError: true })
  expect(calls[0]).toMatchObject(CALL)
  expect(ended).toBe(2)
})

test('a question of the hands stands in both, one begun before too, and either answers it', () => {
  const channel = channels()
  const [code, card] = [channel(), channel()]
  const words: unknown[] = []
  const at = {
    tool: () => null as never,
    asks: () => [ASK],
    word: (...is: unknown[]) => void words.push(is),
    shown: () => [],
  }
  appsDone(at, card)
  const told: (readonly HandsAskTold[])[] = []
  appsAsked((all, answer) => {
    told.push(all)
    answer(ASK, true)
  }, code)
  expect(told).toEqual([[ASK]])
  expect(words).toEqual([[ASK, true]])
})

test('a call is the last where it says so and was carried out', async () => {
  const channel = channels()
  const [code, card] = [channel(), channel()]
  const ends: boolean[] = []
  const tool = {
    info: { name: 'app' } as never,
    call: async ({ program }: Readonly<Record<string, unknown>>) => ({
      text: '',
      isError: program === 'fails()',
    }),
  }
  const at = {
    tool: () => ({ tool, ends: (last: boolean) => void ends.push(last) }),
    asks: () => [],
    word: () => undefined,
    shown: () => [],
  }
  appsDone(at, card)
  const line = appsAsked(() => undefined, code)
  const program = "click('Next')"
  for (const input of [{ program, last: true }, { program }, { program: 'fails()', last: true }])
    await line.call({ ...CALL, input })
  expect(ends).toEqual([true, false, false])
})

test('an app comes in front by a program that opens one', () => {
  const programs = ["open('Mail')", "const mail = open ('Mail')\nmail.click('Send')"]
  const others = ["click('Open')", "panel.open('Mail')", "reopen('Mail')"]
  expect([...programs, ...others].map((program) => opensApp({ program }))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ])
  expect(opensApp({})).toBe(false)
})

const none = () => undefined
const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}
const AT: WingPlace = { x: 0, y: 0, width: 480, height: 90 }

test('the chat goes with the first app of a turn, from its place here, and is left to them after', async () => {
  const from: WingPlace[] = []
  setPreference('wing', true)
  const gone = setWing({
    on: none,
    full: none,
    open: none,
    from: none,
    lands: none,
    look: none,
    allow: none,
    mayHear: () => Promise.resolve(true),
    now: none,
    hear: () => none,
    there: () => Promise.resolve({ reads: true, sees: true }),
  })
  await turns()
  let since = 1
  let place: WingPlace | null = AT
  const calls: AppCall[] = []
  const store = {
    snapshot: () => ({ view: { open: { c1: { id: 'c1', turn: { since } } } } }),
  } as unknown as PageStore
  const { tool } = appTools({
    store,
    wing: { from: (at) => void from.push(at) },
    folder: () => '/w/shop',
    line: {
      call: (what) => Promise.resolve(calls.push(what)).then(() => ({ text: '', isError: false })),
      stop: none,
    },
    sees: () => place,
  })
  const opens = async () => tool('c1')?.call({ program: "open('Mail')" })
  await tool('c1')?.call({ program: 'look()' })
  await opens()
  await opens()
  since = 2
  await opens()
  // Another chat is before them: this one stays where it is.
  since = 3
  place = null
  await opens()
  expect(calls.map(({ seen }) => seen)).toEqual([false, true, false, true, false])
  expect(from).toEqual([AT, AT])
  // Turned off, there is no such tool.
  setPreference('wing', false)
  expect(tool('c1')).toBeNull()
  gone()
})

test('the chats Wing shows are heard by a window that opens before it or after, until Wing goes', () => {
  const channel = channels()
  const [early, card, late] = [channel(), channel(), channel()]
  let chats: readonly string[] = ['c1']
  const before = wingShows(() => true, early)
  let changes = 0
  before.follow(() => void (changes += 1))
  const at = { tool: () => null as never, asks: () => [], word: () => undefined }
  const end = appsDone({ ...at, shown: () => chats }, card)
  expect([before.has('c1'), before.has('c2'), changes]).toEqual([true, false, 1])
  end.shows()
  expect(changes).toBe(1)
  chats = ['c2']
  end.shows()
  const after = wingShows(() => true, late)
  after.follow(() => undefined)
  expect([before.has('c1'), before.has('c2'), after.has('c2')]).toEqual([false, true, true])
  end.stop()
  expect([before.has('c2'), after.has('c2')]).toEqual([false, false])
})
