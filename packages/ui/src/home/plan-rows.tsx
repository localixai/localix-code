/**
 * One agent's plan usage as Settings draws a thing: a group named for the agent, with the plan
 * and account it says and when its figures were said under the name, and each window a row of
 * the ui's one settings row: the window's name over when it resets, then its share and a short
 * meter at the row's end, in the ink until 80 %, the warning tone from there and the error tone
 * from 95 %. Stale figures (a window has reset since) step down to the faint ink and say so; a
 * window past its own reset shows no figure at all: what it held before says nothing of now.
 */
import type { PlanUsage, PlanWindow } from '@localix-code/contracts'

import {
  lapsed,
  level,
  resetText,
  STALE,
  staleText,
  updatedText,
  windowTitle,
} from '@localix-code/view'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { RollingNumber } from '../motion/rolling-number.tsx'
import { Group } from './daemon-rows.tsx'

/** A share as a whole number of the window, 0 to 100. */
const whole = (percent: number): number => Math.round(Math.min(100, Math.max(0, percent)))

/** What a window's row says: its level, the line under its name, and its share if it is known. */
function said(window: PlanWindow, now: number) {
  const resets = resetText(window.resetsAt, now)
  if (!lapsed(window, now))
    return { level: level(window.percent), under: resets, used: whole(window.percent) }
  // Past its own reset: no figure and an empty meter, with what it held before under its name.
  const under = `${resets}; it was at ${whole(window.percent)}% before`
  return { level: 'normal' as const, under, used: null }
}

function WindowRow({ window, now }: { readonly window: PlanWindow; readonly now: number }) {
  const title = windowTitle(window)
  const { level: tone, under, used } = said(window, now)
  return (
    <div className="lx-setting lx-quota-row" data-level={tone} data-two={under ? true : undefined}>
      {under ? (
        <span className="lx-setting-name lx-setting-stack">
          <span className="lx-setting-line">{title}</span>
          <span className="lx-setting-detail">{under}</span>
        </span>
      ) : (
        <span className="lx-setting-name">{title}</span>
      )}
      {used === null ? (
        <span className="lx-quota-share" aria-label="Not known since its reset">
          —
        </span>
      ) : (
        <span className="lx-quota-share">
          <RollingNumber value={used} suffix="%" />
        </span>
      )}
      <span
        className="lx-quota-bar"
        {...(used === null
          ? { 'aria-hidden': true }
          : {
              role: 'progressbar',
              'aria-label': `${title} used`,
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-valuenow': used,
            })}
      >
        <span className="lx-quota-fill" style={{ transform: `scaleX(${(used ?? 0) / 100})` }} />
      </span>
    </div>
  )
}

export function PlanGroup(props: {
  readonly usage: PlanUsage
  readonly now: number
  /** The agent's name, the group's title. */
  readonly name: string
  /** The agent's mark SVG from localixd; draws a monogram when absent. */
  readonly icon?: string | null
  /** The plan and account the agent says it uses ("Claude Max · a@b.c"). */
  readonly whose?: string | null
}) {
  const { usage, now } = props
  const stale = STALE[usage.state]
  const when = stale ? staleText(usage, now) : updatedText(usage, now)
  const note = [props.whose, when].filter(Boolean).join(' · ')
  const head = (
    <span className="lx-quota-head">
      <HarnessIcon svg={props.icon ?? null} name={props.name} size={16} />
      <span>{props.name}</span>
    </span>
  )
  return (
    <div className="lx-quota" data-stale={stale ? '' : undefined}>
      <Group head={head} {...(note === '' ? {} : { note })}>
        {usage.windows.map((window) => (
          <WindowRow key={window.id} window={window} now={now} />
        ))}
      </Group>
    </div>
  )
}
