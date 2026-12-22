/**
 * An act in one of the window's own pages (`hands/mac-page.ts`), over a fake probe: its answer
 * comes only once what the page asked its server for has come and is drawn (the shell's `answers`),
 * the same for an act, keys and typing; a page that asked for nothing is not waited for, one that
 * asks again and again is waited for a few times over, one that went on is followed through its
 * load. Once the act is done nothing that comes after says it was not: a page that went away and
 * the person's stop are told by what is asked of the page next.
 */
import { describe, expect, test } from 'bun:test'

import { macPage } from '../src/host/hands/mac-page.ts'
import type { PageProbes } from '../src/host/platform/port.ts'
import { fakePages } from './support/pages.ts'

const none = () => undefined

/** Page `p` whose waits for its server end as `answers` says, one after another; `calls` say
 *  otherwise of the probe's own. A stop ends what waits there, as the shell's link does. */
function rig(
  answers: () => Promise<unknown>,
  calls: Readonly<Record<string, (() => Promise<unknown>) | undefined>> = {},
) {
  const { pages, tell } = fakePages()
  const asked: string[] = []
  const controller = new AbortController()
  const { signal } = controller
  const stopped = new Promise<never>((_, fail) => {
    signal.addEventListener('abort', () => fail(new Error('the person stopped your work')))
  })
  stopped.catch(none)
  const ended = (work: Promise<unknown>) => Promise.race([work, stopped])
  const probes: PageProbes = {
    call: async (_page, name) => {
      asked.push(name)
      const own = calls[name]
      if (own !== undefined) return ended(own())
      if (name === 'answers') return answers()
      if (name === 'settle') return { navigating: false }
      return name === 'keys' ? { pressed: 1 } : null
    },
    told: () => [],
    shoot: () => Promise.reject(new Error('no picture')),
    stop: none,
  }
  const state = (epoch: string, loading: boolean) =>
    tell('p', {
      url: 'https://a.test/',
      title: '',
      loading,
      back: false,
      forward: false,
      failed: null,
      epoch,
    })
  state('e-1', false)
  const stop = () => controller.abort(new Error('the person stopped your work'))
  return { page: macPage('p', probes, { ...pages, go: none }, signal), asked, state, stop }
}

/** A call that never answers. */
const never = () => new Promise<unknown>(none)

/** Why `work` failed. */
const failure = (work: Promise<unknown>) =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

/** Whether `work` has settled by the next turn. */
const settled = async (work: Promise<unknown>): Promise<boolean> => {
  let done = false
  void work.then(
    () => (done = true),
    () => (done = true),
  )
  await Bun.sleep(0)
  return done
}

describe("an act's answer in a page of the window", () => {
  const click = { op: 'click', ref: 'e1', epoch: '1' } as const
  for (const [how, act] of [
    ['an act', (page: ReturnType<typeof macPage>) => page.act(click)],
    ['keys', (page: ReturnType<typeof macPage>) => page.keys(['Enter'], 0)],
    ['typing', (page: ReturnType<typeof macPage>) => page.type('shoes')],
  ] as const) {
    test(`waits for what ${how} had the page ask its server for`, async () => {
      const waits: ((came: string) => void)[] = []
      const { page, asked } = rig(() => new Promise((came) => waits.push(came)))
      const done = act(page)
      expect(await settled(done)).toBe(false)
      waits[0]?.('came')
      expect(await settled(done)).toBe(false)
      // The answer is drawn before the page is read, and may have the page ask for more.
      expect(asked.slice(1)).toEqual(['settle', 'answers', 'settle', 'answers'])
      waits[1]?.('none')
      await done
    })
  }

  test('comes at once when the page asked for nothing', async () => {
    const { page, asked } = rig(async () => 'none')
    await page.act(click)
    expect(asked).toEqual(['act', 'settle', 'answers'])
  })

  test('comes after a few rounds of a page that never stops asking', async () => {
    const { page, asked } = rig(async () => 'came')
    await page.act(click)
    expect(asked.filter((name) => name === 'answers')).toHaveLength(3)
  })

  test('follows a page that went on as it waited', async () => {
    let gone: (came: string) => void = none
    const { page, state } = rig(() => new Promise((came) => (gone = came)))
    const done = page.act(click)
    await Bun.sleep(0)
    state('e-1', true)
    gone('gone')
    expect(await settled(done)).toBe(false)
    state('e-2', true)
    expect(await settled(done)).toBe(false)
    state('e-2', false)
    await done
  })

  test('is that it was done, though the page went away as it was waited for', async () => {
    const { page, asked } = rig(() => Promise.reject(new Error('the page was closed')))
    expect(await page.act(click)).toEqual({})
    expect(await page.keys(['Enter'], 0)).toBe(1)
    await page.type('shoes')
    // Nothing is waited for in a page that is gone, no load of it either.
    expect(asked.filter((name) => name === 'settle')).toHaveLength(3)
  })
})

describe("the person's stop", () => {
  const click = { op: 'click', ref: 'e1', epoch: '1' } as const

  for (const [when, waits] of [
    ['the page settles', { settle: never }],
    ['its answers are waited for', { answers: never }],
    ['the load it started is followed', { settle: async () => ({ navigating: true }) }],
  ] as const) {
    test(`as ${when} leaves the act done and is heard by whatever comes next`, async () => {
      const { page, asked, stop } = rig(async () => 'none', waits)
      const done = page.act(click)
      expect(await settled(done)).toBe(false)
      stop()
      expect(await settled(done)).toBe(true)
      expect(await done).toEqual({})
      const before = asked.length
      for (const next of [
        () => page.act(click),
        () => page.type('shoes'),
        () => page.keys(['Enter'], 0),
        () => page.snapshot(),
        () => page.waitFor('Saved', 100),
        () => page.toolbar('back'),
        () => page.goto('https://b.test/'),
      ])
        expect(await failure(next())).toBe('the person stopped your work')
      expect(asked).toHaveLength(before)
    })
  }

  test('as an act is on its way to the page says so of that act', async () => {
    const { page, stop } = rig(async () => 'none', { act: never })
    const done = failure(page.act(click))
    stop()
    expect(await done).toBe('the person stopped your work')
  })

  test('ends an address on its way at once', async () => {
    const { page, stop } = rig(async () => 'none')
    const done = failure(page.goto('https://slow.test/'))
    stop()
    expect(await done).toBe('the person stopped your work')
  })
})
