/**
 * What is pressed in an app of the person's, a control or a command of its menu. A press is an act as any
 * other, let by the mode the person has the session in; what the agent says is to be asked (`asks`) waits
 * for their word, put with what is really pressed (`app-word.ts`).
 */
import type { Acted, ProbeAct } from '@localix-code/hands'
import { readActed } from '@localix-code/hands'

import { again } from './app-again.ts'
import { forChosen, isCommand } from './app-asked.ts'
import type { Args, AppUnder, Known, Outline, Read } from './app-known.ts'
import { appNow, menuIn } from './app-known.ts'
import type { Fact } from './app-word.ts'
import { factOf, ofWhat } from './app-word.ts'

/** Between the parts of a menu command's path. */
export const STEP = ' › '

export const SAID_NO = 'the person said no: leave it, and tell them what is left for them to press'
/** They are away: the question stays before them, and the same call waits for it on. */
export const NOT_YET =
  'the person has not answered yet, and the question still stands: make the very same call again to go on waiting'

const nothing = () => Promise.resolve({ said: '', is: '' })
const OTHERS =
  'stale: what is chosen there is no longer what the person was asked about: read the app again'
const ANOTHER =
  'stale: another thing stands there now than the person was asked about: read the app again'

/** What the person said; null, nothing yet. */
export type Asks = (words: string, yes: string) => Promise<boolean | null>

/** The desk's word for what goes to the Trash, which it does only as it is told that this is meant. */
const isToAsk = (error: unknown): boolean => /^(Error: )?ask:/.test(String(error))

/** The desk's word for what would be pressed by a choice, where that is more than the words it was asked for by:
 *  its whole name; null, the error is another. */
const calledIn = (error: unknown): string | null =>
  /^(?:Error: )?called: (.+)$/su.exec(String(error))?.[1] ?? null

interface PressPorts {
  readonly ask: (what: string, args: Args) => Promise<unknown>
  readonly outline: Outline
  /** Puts a question to the person. */
  readonly asks: Asks
  readonly changed: (most: number) => Promise<unknown>
  readonly known: Known
  readonly app: AppUnder
}

export function presses({ ask, outline, asks, changed, known, app: under }: PressPorts) {
  // Another app may have come in front since: a question is asked of the one it is about.
  const isSettings = () => appNow(under, known).settings
  /** What the agent wants the person asked, till they have been, and all that is for, where it is a whole form; null, nothing. */
  let wanted: { readonly words: string; readonly all: string | undefined } | null = null
  const wants = (words: string | null, all?: string) =>
    void (wanted = words === null ? null : { words, all })
  const word = async ({ does: one, to, of = nothing, isLong }: Fact): Promise<boolean> => {
    if (wanted === null) return false
    const { words, all } = wanted
    const about = await of()
    // The window takes the keys for its question, and an open menu shuts by that; it is opened again after.
    if (known.menu !== null) await ask('shut', { within: 0 })
    const { name } = appNow(under, known)
    const does = all === undefined ? one : 'Fill In'
    const fact =
      all !== undefined
        ? `Fill in the form in ${name}: ${all}`
        : isLong === true
          ? `${does} in ${name}: ${to}`
          : `${does} ${to}${about.said} in ${name}`
    const said = await asks(`${words}\n${fact}`, does)
    if (said === false) known.menu = null
    if (said !== true) throw new Error(said === null ? NOT_YET : SAID_NO)
    const now = await of()
    if (now.is !== about.is || now.said !== about.said) throw new Error(OTHERS)
    wanted = null
    return true
  }
  const command = async (said: string): Promise<Acted> => {
    await word({ does: 'Choose', to: `“${said}”`, of: () => forChosen(ask) })
    return readActed(await ask('press-command', { path: said.split(STEP) }))
  }
  let hasAgreed = false
  let isOpen = false
  const act = async (one: ProbeAct) => {
    const reply = await ask('act', { ...one })
    isOpen = menuIn(reply) === true
    return readActed(reply)
  }
  /** Opens again the menu that a command stood in. */
  const reopen = async (): Promise<boolean> => {
    if (under.reopen !== undefined) return under.reopen()
    if (known.menu === null) return false
    // They have just said yes to it: it is done before their eyes.
    await ask('act', { ...known.menu.by, ...(hasAgreed ? { quiet: false } : {}) })
    return true
  }
  const steadily = again({ outline, act, reopen, changed })
  const readAs = (ref: string, epoch: string): Read => {
    const control = known.controls.get({ ref, epoch })
    // The person cannot be asked about a control nobody can name.
    if (control === undefined) throw new Error(`stale: ${ref} is not known, read the app again`)
    return control
  }
  /** An app that has drawn its lines anew while the person thought has the same control stand for another of them. One that is gone is told of by the act. */
  const stands = async (ref: string, { name }: Read): Promise<void> => {
    if (name === '') return
    const seen = await outline({ within: ref }).catch(() => null)
    const now = seen?.elements.find((each) => each.ref === ref)
    if (now !== undefined && now.name !== name) throw new Error(ANOTHER)
  }
  const pressed = async (one: ProbeAct): Promise<Acted> => {
    const control = readAs(one.ref, one.epoch)
    const fact = factOf(one, control, readAs)
    hasAgreed = await word({ ...fact, of: () => ofWhat(ask, known, control) })
    if (hasAgreed) await stands(one.ref, control)
    const done = (now: ProbeAct, isNamed = false) =>
      steadily(
        { ...now, ...(hasAgreed || isNamed ? { asked: true } : {}) },
        control,
        under.stays === true || isSettings() || !hasAgreed,
      )
    const acted = await done(one).catch((error: unknown) => {
      const called = calledIn(error)
      // It is told what stands there, and that this is what is meant.
      if (called !== null) return done({ ...one, value: called }, true)
      if (one.op === 'drag' && isToAsk(error)) return done(one, true)
      throw error
    })
    if (isOpen && one.op !== 'hover' && !isCommand(control)) known.menu = { of: control, by: one }
    return acted
  }
  return { wants, word, command, pressed }
}
