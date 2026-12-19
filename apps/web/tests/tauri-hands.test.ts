/**
 * The agent's hands in the Mac's pages over the shell (`tauri-hands.ts`), against a fake shell:
 * the probe sent once, each call a command answered by a `hands` event matched by its ask, a read
 * made again when its document went on, a call that changes the page never (its outcome is
 * unknown), the page's notices kept until drained, a call with no answer ended at its bound, the
 * person's stop ending what waits on a page, and a picture answered by a `shot` event.
 */
import { describe, expect, test } from 'bun:test'

import { unknownOutcome } from '@localix-code/hands'

import type { HandsTold } from '../src/host/platform/tauri-hands.ts'
import { tauriHands } from '../src/host/platform/tauri-hands.ts'

interface Invoked {
  readonly command: string
  readonly args: Record<string, unknown>
}

/** What hears the shell's events before the link listens. */
const unheard = (): void => undefined

/** A shell whose `answer` decides what each `page_hands` and `page_shot` comes to. */
function shell(answer: (invoked: Invoked) => HandsTold | null | 'refuse') {
  const invoked: Invoked[] = []
  let heard: (told: { readonly kind: string }) => void = unheard
  let sources = 0
  const hands = tauriHands(
    {
      invoke: async (command, args) => {
        invoked.push({ command, args })
        if (command === 'page_hands_install') return null
        const told = answer({ command, args })
        if (told === 'refuse') throw new Error('no page p1')
        // The event comes after the command answered, as the shell's does.
        if (told !== null) queueMicrotask(() => heard(told))
        return null
      },
      listen: (hear) => {
        heard = hear
      },
      probe: async () => {
        sources += 1
        return 'PROBE'
      },
    },
    50,
  )
  return { hands, invoked, sources: () => sources, tell: (told: { kind: string }) => heard(told) }
}

const ask = (invoked: Invoked) => Number(invoked.args['ask'])

const replied = (invoked: Invoked, reply: object): HandsTold => ({
  kind: 'hands',
  id: String(invoked.args['id']),
  ask: ask(invoked),
  epoch: 'e-1',
  reply,
})

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

describe("the hands' link to the Mac's pages", () => {
  test('the probe is sent once, and a call is answered by its ask', async () => {
    const { hands, invoked, sources } = shell((one) => replied(one, { ok: { pressed: 2 } }))
    expect(await hands.call('p1', 'keys', { keys: ['a', 'b'] })).toEqual({ pressed: 2 })
    expect(await hands.call('p1', 'snapshot', null)).toEqual({ pressed: 2 })
    expect(sources()).toBe(1)
    expect(invoked.map((one) => one.command)).toEqual([
      'page_hands_install',
      'page_hands',
      'page_hands',
    ])
    expect(invoked[0]?.args).toEqual({ source: 'PROBE' })
    expect(invoked[1]?.args).toMatchObject({ id: 'p1', name: 'keys', args: { keys: ['a', 'b'] } })
  })

  test('a read whose document went on is made again; an act never is', async () => {
    let calls = 0
    const lost = (one: Invoked): HandsTold => {
      calls += 1
      return calls === 1
        ? { kind: 'hands', id: 'p1', ask: ask(one), epoch: 'e-1', lost: true }
        : replied(one, { ok: 'again' })
    }
    expect(await shell(lost).hands.call('p1', 'snapshot', null)).toBe('again')
    calls = 0
    expect(await failure(shell(lost).hands.call('p1', 'act', { ref: 'e2' }))).toBe(
      unknownOutcome('act'),
    )
  })

  test("the probe's error, the shell's error and a refused command each fail the call", async () => {
    const err = shell((one) => replied(one, { err: 'stale: the page changed since the snapshot' }))
    expect(await failure(err.hands.call('p1', 'act', {}))).toContain('stale')
    const error = shell((one) => ({
      kind: 'hands',
      id: 'p1',
      ask: ask(one),
      epoch: null,
      error: 'the page was closed',
    }))
    expect(await failure(error.hands.call('p1', 'snapshot', null))).toBe('the page was closed')
    expect(await failure(shell(() => 'refuse').hands.call('p1', 'snapshot', null))).toBe(
      'no page p1',
    )
  })

  test('what the page told is kept for its page until drained or stopped', async () => {
    const { hands } = shell((one) =>
      replied(one, { ok: null, told: [{ kind: 'toast', text: 'Saved' }] }),
    )
    await hands.call('p1', 'act', {})
    expect(hands.told('p2')).toEqual([])
    expect(hands.told('p1')).toEqual([{ kind: 'toast', text: 'Saved' }])
    expect(hands.told('p1')).toEqual([])

    await hands.call('p1', 'act', {})
    hands.stop('p1', 'closed')
    expect(hands.told('p1')).toEqual([])
  })
})

describe("the hands' link to the Mac's pages, when nothing answers", () => {
  test('a call no answer comes for ends at its bound', async () => {
    expect(await failure(shell(() => null).hands.call('p1', 'snapshot', null))).toContain(
      'the page did not answer `snapshot`',
    )
  })

  test("the person's stop ends what waits on that page alone", async () => {
    const { hands } = shell(() => null)
    const here = failure(hands.call('p1', 'act', {}, 10_000))
    const there = failure(hands.call('p2', 'act', {}, 30))
    await new Promise((resolve) => setTimeout(resolve, 5))
    hands.stop('p1', 'the person stopped your work in this page')
    expect(await here).toBe('the person stopped your work in this page')
    expect(await there).toContain('did not answer')
  })

  test('a picture is answered by its shot, or says why there is none', async () => {
    const { hands, invoked } = shell((one) =>
      one.args['rect'] === null
        ? {
            kind: 'shot',
            id: 'p1',
            ask: ask(one),
            shot: { data: '/9j/', mimeType: 'image/jpeg', width: 1440, height: 900 },
          }
        : { kind: 'shot', id: 'p1', ask: ask(one), error: 'the element is not in sight' },
    )
    expect(await hands.shoot('p1', null)).toEqual({
      picture: { data: '/9j/', mimeType: 'image/jpeg' },
      width: 1440,
      height: 900,
    })
    const rect = { x: 0, y: 900, width: 10, height: 10 }
    expect(await failure(hands.shoot('p1', rect))).toBe('the element is not in sight')
    expect(invoked.at(-1)?.args).toMatchObject({ id: 'p1', rect })
  })

  test("the pages' own kinds are not the hands'", async () => {
    const { hands, tell } = shell((one) => replied(one, { ok: 1 }))
    tell({ kind: 'state' })
    tell({ kind: 'picked' })
    expect(await hands.call('p1', 'ready', null)).toBe(1)
  })
})
