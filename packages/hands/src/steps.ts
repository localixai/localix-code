/**
 * Several steps in one call (`{"action": "steps"}`): each an action's object or a short command's
 * string (`short.ts`). Every step is checked before the first runs; they run in order, and the
 * first that fails or misses stops the rest. The answer is a line a step and, once, the page of the
 * last step run.
 */
import type { Done } from './page.ts'
import { unread } from './interact.ts'
import type { KeyPrefix } from './keys.ts'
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

/** One step read and checked, its tab keyed under `prefix`; `last` whether it is the call's last. */
function planned(given: unknown, at: number, last: boolean, prefix: KeyPrefix): Step {
  const said = (why: string) => new Error(`step ${at + 1}: ${why}`)
  let step: Step
  if (typeof given === 'string') {
    try {
      step = stepOf(given, prefix)
    } catch (error) {
      throw said(`${error instanceof Error ? error.message : String(error)}; nothing was done`)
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
  if (action === 'interact') {
    try {
      unread(step)
    } catch (error) {
      throw said(error instanceof Error ? error.message : String(error))
    }
  }
  return step
}

/** Every step as an action, each checked: a step that is wrong is refused before any runs. A
 *  short step's tab is a key under `prefix`, the tabs' own. */
export function planSteps(given: unknown, prefix: KeyPrefix = ''): Step[] {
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
  return given.map((step: unknown, at) => planned(step, at, at === given.length - 1, prefix))
}

/** The line that says the steps after step `at` of `total` were not done. */
function stopped(at: number, total: number): string {
  const left =
    total - at === 1 ? `step ${total} was not done` : `steps ${at + 1}-${total} were not done`
  return `Stopped at step ${at} of ${total}: ${left}.`
}

/** What runs one step, and what is done between two (the caller's reads of its pages restored). */
export interface StepRunner {
  (step: Step): Promise<Done>
}

/** The steps run in order until one fails or misses; `between` runs before each but the first. */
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
    if (at > 0 && now() - started > MOST_MS) {
      lines.push(`The call's 60 s ran out. ${stopped(at, total)}`)
      return { ...before, report: lines.join('\n'), missed: true }
    }
    if (at > 0) between()
    let out: Done
    try {
      out = await run(step)
    } catch (error) {
      if (total === 1) throw error
      lines.push(`${number}. ${error instanceof Error ? error.message : String(error)}`)
      if (number < total) lines.push(stopped(number, total))
      throw new Error(lines.join('\n'), { cause: error })
    }
    if (total === 1) return out
    lines.push(`${number}. ${out.report}`)
    if (number === total || out.missed) {
      if (number < total) lines.push(stopped(number, total))
      return { ...out, report: lines.join('\n') }
    }
    before = out
  }
  return before
}
