/**
 * What the agents do now, as a phone keeps it on its lock screen while the app is out of sight
 * (docs/ui.md "Menus, suggestions and notices"): the one chat at work by its title, the step of
 * its plan it is on and how many are done, or how many chats work. The shell shows it only while
 * the person is away, and its service keeps the app linked meanwhile, so what the agent asks or
 * finishes is heard. None while nothing works, while the computer is not linked, or where the
 * person wants no notifications. Pure.
 */
import type {
  NotificationMode,
  Phase,
  PlanStatus,
  SessionRow,
  ViewState,
} from '@localix-code/contracts'

import { folderName } from '../lib/paths.ts'

export interface WorkNow {
  readonly title: string
  readonly detail: string
  /** The plan's steps done and all of them; null where the one chat keeps no plan. */
  readonly steps: { readonly done: number; readonly all: number } | null
}

const TOLD: { readonly [M in NotificationMode]: boolean } = { all: true, waiting: true, off: false }

/** Whether the link is there, or on its way back. */
const LINKED: { readonly [P in Phase]: boolean } = {
  starting: true,
  ready: true,
  missing: false,
  failed: false,
  stopped: false,
}

const WORKS: { readonly [T in SessionRow['turn']]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

const WORDS: { readonly [T in SessionRow['turn']]: string } = {
  idle: 'Working',
  running: 'Working',
  waiting: 'Waiting for you',
}

/** Whether the plan's step is what the agent does, which a question it waits on is not. */
const AT_STEP: { readonly [T in SessionRow['turn']]: boolean } = {
  idle: false,
  running: true,
  waiting: false,
}
const UNDER_WAY: { readonly [S in PlanStatus]: boolean } = {
  pending: false,
  in_progress: true,
  completed: false,
}
const DONE: { readonly [S in PlanStatus]: boolean } = {
  pending: false,
  in_progress: false,
  completed: true,
}

/** A plan of one step says no more than the chat's title. */
const PLAN_LEAST = 2

function oneAtWork(view: ViewState, row: SessionRow): WorkNow {
  const folder = folderName(row.cwd)
  const title = row.title.trim() || 'New session'
  const plan = view.open[row.id]?.plan ?? []
  const words = WORDS[row.turn]
  const doing = AT_STEP[row.turn] ? plan.find((entry) => UNDER_WAY[entry.status])?.text : undefined
  return {
    title,
    detail: doing ?? (folder === '' ? words : `${words} · ${folder}`),
    steps:
      plan.length < PLAN_LEAST
        ? null
        : { done: plan.filter((entry) => DONE[entry.status]).length, all: plan.length },
  }
}

export function workNow(view: ViewState): WorkNow | null {
  if (!TOLD[view.settings.notifications] || !LINKED[view.connection.phase]) return null
  const rows = view.sessions.filter((row) => WORKS[row.turn])
  const [first, ...rest] = rows
  if (first === undefined) return null
  if (rest.length === 0) return oneAtWork(view, first)
  return {
    title: `${rows.length} sessions at work`,
    detail: rows.map((row) => row.title.trim() || 'New session').join(', '),
    steps: null,
  }
}
