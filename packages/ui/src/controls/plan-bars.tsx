/**
 * One harness's plan usage as localixd reports it, each window (five hours, a week) one quiet row:
 * its title and the share used, a thin bar in the ink's tone until 80 %, the warning tone from
 * there and the error tone from 95 %, and under it when it resets. Under the
 * cards, when the figures were said; stale figures (a window reset since) are dimmed and say so,
 * and a window past its own reset shows no figure at all: what it held before says nothing of now.
 * A harness that reports none says so in one dim line. `compact` draws one line instead: the
 * harness and `42% 5h · 17% wk`, for narrow places.
 */
import type { PlanUsage, PlanWindow } from '@localix-code/contracts'

import {
  chipText,
  lapsed,
  level,
  REPORTS,
  resetText,
  STALE,
  staleText,
  updatedText,
  windowTitle,
} from '@localix-code/view'
import { RollingNumber } from '../motion/rolling-number.tsx'

export interface PlanBarsProps {
  readonly usage: PlanUsage
  readonly now: number
  readonly compact?: boolean
  /** Names the harness in front, for a list of several. */
  readonly name?: string | null
  /** Beside the name: the plan and account the harness says it uses ("Claude Max · a@b.c"). */
  readonly whose?: string | null
}

/** A window past its own reset: its title, no figure (the old one says nothing of now), an empty
 *  bar, and when it reset with what it held before. */
function LapsedCard({ window, now }: { readonly window: PlanWindow; readonly now: number }) {
  const before = Math.round(Math.min(100, Math.max(0, window.percent)))
  return (
    <section className="lx-quota-card" data-level="normal" data-lapsed="">
      <p className="lx-quota-head">
        <span className="lx-quota-title">{windowTitle(window)}</span>
        <span className="lx-quota-used" aria-label="Not known since its reset">
          —
        </span>
      </p>
      <span className="lx-quota-bar" aria-hidden="true">
        <span className="lx-quota-fill" style={{ transform: 'scaleX(0)' }} />
      </span>
      <p className="lx-quota-foot">
        {resetText(window.resetsAt, now)}; it was at {before}% before
      </p>
    </section>
  )
}

function WindowCard({ window, now }: { readonly window: PlanWindow; readonly now: number }) {
  if (lapsed(window, now)) return <LapsedCard window={window} now={now} />
  const used = Math.round(Math.min(100, Math.max(0, window.percent)))
  const title = windowTitle(window)
  const resets = resetText(window.resetsAt, now)
  return (
    <section className="lx-quota-card" data-level={level(window.percent)}>
      <p className="lx-quota-head">
        <span className="lx-quota-title">{title}</span>
        <span className="lx-quota-used">
          <RollingNumber value={used} suffix="%" />
        </span>
      </p>
      <span
        className="lx-quota-bar"
        role="progressbar"
        aria-label={`${title} used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used}
      >
        <span className="lx-quota-fill" style={{ transform: `scaleX(${used / 100})` }} />
      </span>
      {resets ? <p className="lx-quota-foot">{resets}</p> : null}
    </section>
  )
}

export function PlanBars({
  usage,
  now,
  compact = false,
  name = null,
  whose = null,
}: PlanBarsProps) {
  const stale = STALE[usage.state]
  if (!REPORTS[usage.state] || usage.windows.length === 0) {
    return (
      <div className="lx-quota" data-none="">
        {name ? (
          <span className="lx-quota-name" title={name}>
            {name}
          </span>
        ) : null}
        <span className="lx-quota-note">This agent doesn’t report plan usage</span>
      </div>
    )
  }
  if (compact) {
    return (
      <div className="lx-quota" data-compact="" data-stale={stale ? '' : undefined}>
        {name ? (
          <span className="lx-quota-name" title={name}>
            {name}
          </span>
        ) : null}
        <span className="lx-quota-chip">{chipText(usage, now)}</span>
      </div>
    )
  }
  const said = stale ? staleText(usage, now) : updatedText(usage, now)
  return (
    <div className="lx-quota" data-stale={stale ? '' : undefined}>
      {name ? (
        <p className="lx-quota-who">
          <span className="lx-quota-name" title={name}>
            {name}
          </span>
          {whose ? (
            <span className="lx-quota-whose" title={whose}>
              {whose}
            </span>
          ) : null}
        </p>
      ) : null}
      {usage.windows.map((window) => (
        <WindowCard key={window.id} window={window} now={now} />
      ))}
      {said ? <p className="lx-quota-note">{said}</p> : null}
    </div>
  )
}
