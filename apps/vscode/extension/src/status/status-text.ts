/**
 * What the status bar item says for a `StatusView`, pure and compact: the daemon's phase as one
 * icon, questions waiting for the person (loudest), agents that finished while no chat was on
 * screen, sessions running (a spinning icon) and the plan limit's figure; every word is the tooltip's. The tone is the loudest of the phase, a
 * waiting question and the limit (80 % and 95 %).
 */
import type { Held, StatusView } from '@localix-code/core'

import { limitText, limitTone } from './usage-text.ts'

import type { Tone } from './usage-text.ts'
import { TONES } from './usage-text.ts'

export type { Tone } from './usage-text.ts'

export interface StatusText {
  readonly text: string
  /** The tooltip's first line, Markdown. */
  readonly summary: string
  /** What the item says in words, for a screen reader: its text is icons and figures. */
  readonly label: string
  readonly tone: Tone
}

const PHASE_TEXT: Readonly<Record<StatusView['phase'], { text: string; tip: string; tone: Tone }>> =
  {
    starting: { text: '$(loading~spin)', tip: 'Starting localixd', tone: 'normal' },
    ready: {
      text: '$(comment-discussion)',
      tip: 'localixd is running',
      tone: 'normal',
    },
    missing: { text: '$(warning)', tip: 'localixd is not installed', tone: 'warning' },
    failed: { text: '$(error)', tip: 'localixd failed', tone: 'error' },
    stopped: { text: '$(debug-disconnect)', tip: 'localixd stopped', tone: 'warning' },
  }

/** A settled problem (localixd has no build for this system) is told plainly, not as a warning. */
const SETTLED = {
  text: '$(info)',
  tip: 'localixd does not run on this system yet',
  tone: 'normal',
} as const

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

const loudest = (tones: readonly Tone[]): Tone =>
  tones.reduce((a, b) => (TONES.indexOf(b) > TONES.indexOf(a) ? b : a), 'normal')

export function statusText(status: StatusView, held?: Held): StatusText {
  const phase = status.settled ? SETTLED : PHASE_TEXT[status.phase]
  const parts = [phase.text]
  const tips = [`**${phase.tip}**`]
  const tones: Tone[] = [phase.tone]
  if (status.waiting > 0) {
    parts.push(`$(bell-dot) ${status.waiting}`)
    tips.push(`${plural(status.waiting, 'question waits', 'questions wait')} for you`)
    tones.push('warning')
  }
  if (held !== undefined && held.finished > 0) {
    parts.push(`$(check) ${held.finished}`)
    tips.push(`${plural(held.finished, 'agent', 'agents')} finished`)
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
    parts.push(limitText(status.limit))
    tones.push(limitTone(status.limit.percent))
  }
  const summary = tips.join(' · ')
  // The tooltip lists the plans under its first line; read out, the limit's figure is said here.
  const limit = status.limit === null ? [] : [`plan limit ${limitText(status.limit)}`]
  const label = [summary.replaceAll('**', ''), ...limit].join(' · ')
  return { text: parts.join(' '), summary, label, tone: loudest(tones) }
}
