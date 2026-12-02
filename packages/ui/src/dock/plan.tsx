/**
 * The agent's plan as a compact checklist over the composer: one line with how far it is and the
 * step at work, that opens to every step (a ring to do, a turning ring at work, a check done).
 * The agent alone moves it; once every step is done and the turn is over it goes.
 */
import type { PlanEntryView, PlanStatus } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Fold } from '../controls/fold.tsx'
import { Icon } from '../icons/icon.tsx'
import { RollingNumber } from '../motion/rolling-number.tsx'

const MARKS: { readonly [S in PlanStatus]: ReactNode } = {
  pending: <span className="lx-plan-ring" />,
  in_progress: <span className="lx-spinner" />,
  completed: <Icon name="check" size={12} />,
}

const WORDS: { readonly [S in PlanStatus]: string } = {
  pending: 'To do',
  in_progress: 'In progress',
  completed: 'Done',
}

const DONE: { readonly [S in PlanStatus]: boolean } = {
  pending: false,
  in_progress: false,
  completed: true,
}

export function Plan({
  entries,
  busy,
}: {
  readonly entries: readonly PlanEntryView[]
  readonly busy: boolean
}) {
  const done = entries.filter((entry) => DONE[entry.status]).length
  if (entries.length === 0 || (done === entries.length && !busy)) return null
  const current = entries.find((entry) => !DONE[entry.status])
  const summary = (
    <>
      <Icon name="list" className="lx-fold-mark" />
      <span className="lx-plan-count">
        <RollingNumber value={done} suffix={`/${entries.length}`} />
      </span>
      <span className="lx-plan-current">{current?.text ?? 'All steps done'}</span>
    </>
  )
  return (
    <section className="lx-plan" aria-label="Plan">
      <Fold summary={summary} lazy={false}>
        <ol className="lx-plan-steps">
          {entries.map((entry, index) => (
            // The agent sends the whole plan each time: the position is a step's identity.
            // oxlint-disable-next-line react/no-array-index-key
            <li key={index} className="lx-plan-step" data-status={entry.status}>
              <span className="lx-plan-mark" aria-hidden="true">
                {MARKS[entry.status]}
              </span>
              <span className="lx-sr">{WORDS[entry.status]}: </span>
              <span className="lx-plan-text">{entry.text}</span>
            </li>
          ))}
        </ol>
      </Fold>
    </section>
  )
}
