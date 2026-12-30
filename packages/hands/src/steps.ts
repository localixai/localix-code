/**
 * Several steps in one call (`{"action": "steps"}`): each an action's object or a short command's
 * string (`short.ts`). Every step is checked before the first runs; they run in order, and the
 * first that fails or misses stops the rest, and so does the person, before the next begins. The
 * answer is a line a step and, once, the page of the last step run: a step that is not the call's
 * last may leave its page unread (`later`), and it is read only where the call ends there.
 */
import type { Done } from './page.ts'
import { message, unread } from './interact.ts'
import type { TabWords } from './keys.ts'
import { CHROMES } from './keys.ts'
import { stepOf } from './short.ts'

/** One step, as an action's fields. */
export type Step = Readonly<Record<string, unknown>>

/** The most steps one call runs. */
const MOST_STEPS = 16

/** How long the steps may take: one that would start later is not run. */
const MOST_MS = 60_000

/** The actions a step may be: the host's own (`list` is the tool's, called on its own). */
export const STEP_ACTIONS = ['open', 'interact', 'screenshot', 'guide'] as const

/** An object as a step. An agent that lists what to do in a page often leaves the action out: what
 *  names none, and something to do, is one in the page. */
const named = (given: Step): Step =>
  'action' in given || Object.keys(given).length === 0 ? given : { action: 'interact', ...given }

/** One step read and checked, its tab one of `tabs`; `last` whether it is the call's last. */
function planned(given: unknown, at: number, last: boolean, tabs: TabWords): Step {
  const said = (why: string) => new Error(`step ${at + 1}: ${why}`)
  let step: Step
  if (typeof given === 'string') {
    try {
      step = stepOf(given, tabs)
    } catch (error) {
      throw said(`${message(error)}; nothing was done`)
    }
  } else if (typeof given === 'object' && given !== null && !Array.isArray(given)) {
    step = named(given as Step)
  } else {
    throw said(
      `a step is an action's object or a command's string, not ${JSON.stringify(given)}; nothing was done`,
    )
  }
  const action = typeof step['action'] === 'string' ? step['action'] : ''
  if (!(STEP_ACTIONS as readonly string[]).includes(action)) {
    throw said(
      `a step's \`action\` is one of ${STEP_ACTIONS.join(', ')}, not \`${action}\`; nothing was done`,
    )
  }
  if (action === 'screenshot' && !last)
    throw said('a screenshot is the last step only; nothing was done')
  if (step['asks'] !== undefined && action !== 'interact')
    throw said('`asks` goes with what is done in a window; nothing was done')
  if (action === 'interact') {
    try {
      unread(step)
    } catch (error) {
      throw said(message(error))
    }
  }
  return step
}

/** Every step as an action, each checked: a step that is wrong is refused before any runs. A
 *  short step's tab is one of `tabs`. `tab`: the one the call itself names, which its steps are in
 *  until one names another or opens one. */
export function planSteps(
  given: unknown,
  tabs: TabWords = CHROMES,
  tab: string | null = null,
): Step[] {
  if (!Array.isArray(given) || given.length === 0) {
    throw new Error(
      "`steps` is a list of steps, each an action's object or a command's string (`click e12`): nothing was done",
    )
  }
  if (given.length > MOST_STEPS) {
    throw new Error(
      `a call runs at most ${MOST_STEPS} steps, not ${given.length}: nothing was done`,
    )
  }
  let here = tab
  // An app that a step opens is a tab by its name for the steps after it.
  let known = tabs
  return given.map((one: unknown, at) => {
    const step = planned(one, at, at === given.length - 1, known)
    const opens = step['action'] === 'open' ? (step['app'] ?? step['url']) : undefined
    if (known.names !== undefined && typeof opens === 'string')
      known = { ...known, names: [...known.names, opens] }
    if (typeof step['tab'] === 'string') here = step['tab']
    else if (step['action'] === 'open') here = null
    else if (here !== null && step['action'] !== 'guide') return { ...step, tab: here }
    return step
  })
}

/** Why nothing more may begin, by what `goesOn` throws; null while it may. */
export function stopped(goesOn: (() => void) | undefined): string | null {
  try {
    goesOn?.()
    return null
  } catch (error) {
    return message(error)
  }
}

/** The line that says the steps after step `at` of `total` were not done. */
function left(at: number, total: number): string {
  const undone =
    total - at === 1 ? `step ${total} was not done` : `steps ${at + 1}-${total} were not done`
  return `Stopped at step ${at} of ${total}: ${undone}.`
}

/** The answer of a call cut before a step, by the person (`stop`) or by its time: its page is still
 *  told then, but once they have stopped it nothing more is looked at. */
async function cut(before: Done, stop: string | null, lines: readonly string[]): Promise<Done> {
  const { state } = stop === null && before.later ? await before.later() : before
  return { report: lines.join('\n'), state, missed: true }
}

/** What runs one step; `last` whether it is the call's last. */
export interface StepRunner {
  (step: Step, last: boolean): Promise<Done>
}

/** The steps run in order until one fails or misses; `between` runs before each but the first, and
 *  throws when no more may begin. */
export async function runSteps(
  steps: readonly Step[],
  run: StepRunner,
  between: () => void = () => {},
  now: () => number = () => performance.now(),
): Promise<Done> {
  const total = steps.length
  const started = now()
  const lines: string[] = []
  let before: Done = { report: '', state: null, missed: false }
  for (const [at, step] of steps.entries()) {
    const number = at + 1
    if (at > 0) {
      const late = now() - started > MOST_MS ? "The call's 60 s ran out" : null
      const stop = stopped(between)
      const why = stop ?? late
      if (why !== null) {
        lines.push(`${why}. ${left(at, total)}`)
        return cut(before, stop, lines)
      }
    }
    let out: Done
    try {
      out = await run(step, number === total)
    } catch (error) {
      if (total === 1) throw error
      lines.push(`${number}. ${message(error)}`)
      if (number < total) lines.push(left(number, total))
      throw new Error(lines.join('\n'), { cause: error })
    }
    if (total === 1) return out
    lines.push(`${number}. ${out.report}`)
    if (number === total || out.missed) {
      if (number < total) lines.push(left(number, total))
      return { ...out, report: lines.join('\n') }
    }
    before = out
  }
  return before
}
