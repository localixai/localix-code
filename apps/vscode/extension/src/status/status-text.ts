/**
 * What the status bar item says for a `StatusView`, pure: the daemon's phase, questions waiting
 * for the person (loudest), sessions running (a spinning icon) and the plan limit's figure; the
 * tone is the loudest of the phase, a waiting question and the limit (80 % and 95 %).
 */
import type { PlanUsage } from '@localix-code/contracts'
import type { StatusView } from '@localix-code/core'

import type { Names } from './usage-text.ts'
import { limitText, limitTone } from './usage-text.ts'

import type { Tone } from './usage-text.ts'
import { TONES } from './usage-text.ts'

export type { Tone } from './usage-text.ts'

export interface StatusText {
  readonly text: string
  /** The tooltip's first line, Markdown. */
  readonly summary: string
  readonly tone: Tone
}

const PHASE_TEXT: Readonly<Record<StatusView['phase'], { text: string; tip: string; tone: Tone }>> =
  {
    starting: { text: '$(loading~spin) Localix Code', tip: 'Starting localixd', tone: 'normal' },
    ready: {
      text: '$(comment-discussion) Localix Code',
      tip: 'localixd is running',
      tone: 'normal',
    },
    missing: { text: '$(warning) Localix Code', tip: 'localixd is not installed', tone: 'warning' },
    failed: { text: '$(error) Localix Code', tip: 'localixd failed', tone: 'error' },
    stopped: { text: '$(debug-disconnect) Localix Code', tip: 'localixd stopped', tone: 'warning' },
  }

/** A settled problem (localixd has no build for this system) is told plainly, not as a warning. */
const SETTLED = {
  text: '$(info) Localix Code',
  tip: 'localixd does not run on this system yet',
  tone: 'normal',
} as const

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

const loudest = (tones: readonly Tone[]): Tone =>
  tones.reduce((a, b) => (TONES.indexOf(b) > TONES.indexOf(a) ? b : a), 'normal')

export function statusText(
  status: StatusView,
  plans: readonly PlanUsage[] = status.plans,
  names: Names = String,
): StatusText {
  const phase = status.settled ? SETTLED : PHASE_TEXT[status.phase]
  const parts = [phase.text]
  const tips = [`**${phase.tip}**`]
  const tones: Tone[] = [phase.tone]
  if (status.waiting > 0) {
    parts.push(`$(bell-dot) ${status.waiting}`)
    tips.push(`${plural(status.waiting, 'question waits', 'questions wait')} for you`)
    tones.push('warning')
  }
  if (status.running > 0) {
    parts.push(`$(sync~spin) ${status.running}`)
    tips.push(`${plural(status.running, 'session', 'sessions')} running`)
  }
  if (status.background > 0) {
    parts.push(`$(server-process) ${status.background}`)
    tips.push(`${plural(status.background, 'task', 'tasks')} in the background`)
  }
  if (status.limit !== null) {
    parts.push(`$(dashboard) ${limitText(status.limit, plans, names)}`)
    tones.push(limitTone(status.limit.percent))
  }
  return { text: parts.join(' '), summary: tips.join(' · '), tone: loudest(tones) }
}
