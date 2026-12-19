/**
 * The agent's hands in the Mac's own pages, over the macOS shell (TERM-136; `src-tauri/src/
 * platform/macos/pages`, `hands_commands.rs`): the probe's source sent once (`page_hands_install`,
 * the hands' own build of it), each of the probe's named calls a command under an ask
 * (`page_hands`), and a picture a command too (`page_shot`); what each came to is told later as
 * the shell's `page` event, of kind `hands` or `shot`, matched here by the page and the ask. A call
 * whose document went on before it answered is told lost, and the hands' one policy
 * (`probeAnswer`) reads it: a read is made again, a call that changes the page never, its outcome
 * unknown to the agent. This implements the platform's `PageProbes` (`port.ts`). A page that
 * closed answers what waited on it with why (the shell's). A call no answer comes for ends at its
 * bound, saying so, and a person who stops the agent in a page ends what waits there at once
 * (`stop`). What the page told comes with the replies and is kept until drained.
 */
import type { Picture, ProbeOutcome, ProbeReply } from '@localix-code/hands'
import { Notices, probeAnswer } from '@localix-code/hands'

import type { PageProbes, PageShot } from './port.ts'

/** What the shell tells of a hands call or a picture (`teller.rs`, `Told::Hands`, `Told::Shot`). */
export type HandsTold =
  | {
      readonly kind: 'hands'
      readonly id: string
      readonly ask: number
      readonly epoch: string | null
      readonly reply?: ProbeReply
      readonly lost?: true
      readonly error?: string
    }
  | {
      readonly kind: 'shot'
      readonly id: string
      readonly ask: number
      readonly shot?: Picture & { readonly width: number; readonly height: number }
      readonly error?: string
    }

/** What the hands take of the shell, given so a test can play it. */
export interface HandsShell {
  readonly invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>
  /** Hears this window's `page` events, every kind (the hands take theirs). */
  readonly listen: (heard: (told: { readonly kind: string }) => void) => void
  /** The probe's source, as the page's build made it. */
  readonly probe: () => Promise<string>
}

/** How long a call waits for its reply, and a picture for its own. */
const CALL_MS = 20_000
const SHOT_MS = 10_000

type Settle<T> = (value: T) => void

/** Answers waited for by ask, each ended by its told outcome, its bound (`late`), or the shell's
 *  refusal of its command. */
function waiting<T>(failed: (why: string) => T) {
  const by = new Map<number, { readonly page: string; readonly end: Settle<T> }>()
  return {
    wait: (
      [ask, page]: readonly [number, string],
      ms: number,
      late: T,
      start: () => Promise<unknown>,
    ): Promise<T> =>
      new Promise<T>((done) => {
        const timer = setTimeout(() => end(late), ms)
        const end = (value: T) => {
          clearTimeout(timer)
          by.delete(ask)
          done(value)
        }
        by.set(ask, { page, end })
        start().catch((error: unknown) =>
          end(failed(error instanceof Error ? error.message : String(error))),
        )
      }),
    answer: (ask: number, value: T) => by.get(ask)?.end(value),
    stop: (page: string, why: string) => {
      for (const one of by.values()) if (one.page === page) one.end(failed(why))
    },
  }
}

export function tauriHands(shell: HandsShell, callMs: number = CALL_MS): PageProbes {
  const calls = waiting<ProbeOutcome>((error) => ({ error }))
  const shots = waiting<{ readonly shot?: PageShot; readonly error?: string }>((error) => ({
    error,
  }))
  const notices = new Notices<string>()
  let asks = 0
  let installed: Promise<unknown> | null = null
  const hearers: {
    readonly [K in HandsTold['kind']]: (told: Extract<HandsTold, { kind: K }>) => void
  } = {
    hands: (told) => calls.answer(told.ask, outcomeOf(told)),
    shot: (told) =>
      shots.answer(told.ask, told.shot ? { shot: shotOf(told.shot) } : { error: told.error ?? '' }),
  }
  // The shell tells the pages' other kinds too (`tauri-pages.ts` hears those).
  shell.listen((told) => {
    if (!Object.hasOwn(hearers, told.kind)) return
    const hear = hearers[told.kind as HandsTold['kind']] as (told: HandsTold) => void
    hear(told as HandsTold)
  })
  const install = (): Promise<unknown> => {
    installed ??= shell
      .probe()
      .then((source) => shell.invoke('page_hands_install', { source }))
      .catch((error: unknown) => {
        installed = null
        throw error
      })
    return installed
  }
  const once = async (page: string, name: string, args: unknown, ms: number) => {
    await install()
    asks += 1
    const ask = asks
    const late = {
      error: `the page did not answer \`${name}\`: a dialog of its own may hold it, which is the person's to answer`,
    }
    return calls.wait([ask, page], ms, late, () =>
      shell.invoke('page_hands', { id: page, ask, name, args: args ?? null }),
    )
  }
  return {
    call: (page, name, args, ms = callMs) =>
      probeAnswer(
        name,
        // The shell puts the probe into a document that has none: nothing to do between tries.
        { once: () => once(page, name, args, ms), again: async () => undefined },
        (told) => notices.keep(page, told),
      ),
    told: (page) => notices.drain(page),
    shoot: async (page, rect) => {
      asks += 1
      const ask = asks
      const late = { error: 'the page drew no picture in time' }
      const done = await shots.wait([ask, page], SHOT_MS, late, () =>
        shell.invoke('page_shot', { id: page, ask, rect }),
      )
      if (done.shot === undefined) throw new Error(done.error || 'the page drew no picture')
      return done.shot
    },
    stop: (page, why) => {
      calls.stop(page, why)
      shots.stop(page, why)
      notices.drain(page)
    },
  }
}

/** A told call's outcome. */
function outcomeOf(told: Extract<HandsTold, { kind: 'hands' }>): ProbeOutcome {
  if (told.reply !== undefined) return { reply: told.reply }
  if (told.lost === true) return { lost: true }
  return { error: told.error ?? 'the page answered nothing' }
}

const shotOf = (shot: NonNullable<Extract<HandsTold, { kind: 'shot' }>['shot']>): PageShot => ({
  picture: { data: shot.data, mimeType: shot.mimeType },
  width: shot.width,
  height: shot.height,
})
