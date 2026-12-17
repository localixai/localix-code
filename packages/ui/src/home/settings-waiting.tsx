/**
 * A page of Settings whose rows are the machine's or the account's, while they are on their way:
 * the section's own rows at their height, each label, line and control drawn as the kit's
 * skeleton (`docs/ui.md`, Waiting: structure first). Never an empty page that fills later, and
 * never an answer said too soon ("No agent yet." while the machine is still being reached).
 */
import type { Phase, ViewState } from '@localix-code/contracts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'

import type { ReactNode } from 'react'

import { SkeletonBar, useArrives } from '../controls/skeleton.tsx'
import { accountRead } from './account-foot.tsx'
import type { SettingsPlace } from './settings-at.ts'
import { MachineWait } from './machine-wait.tsx'

/** Each row's label, of a length a label has: a bar's width in the text's own measure. */
const WIDTHS = ['9rem', '6.5rem', '11rem', '8rem']

export function SettingsWaiting(props: { readonly rows?: number }) {
  return (
    <MachineWait>
      <SettingsRowsWaiting rows={props.rows ?? 3} />
    </MachineWait>
  )
}

/** The section's rows at their height, each part a skeleton. */
function SettingsRowsWaiting(props: { readonly rows: number }) {
  return (
    <div className="lx-waiting" aria-busy="true">
      <SettingsSection>
        {Array.from({ length: props.rows }, (_, index) => (
          <SettingsRow
            key={index}
            label={<SkeletonBar width={WIDTHS[index % WIDTHS.length] ?? '8rem'} height={11} />}
            hint={<SkeletonBar width="14rem" height={8} />}
          >
            <SkeletonBar width="3.5rem" height={10} />
          </SettingsRow>
        ))}
      </SettingsSection>
    </div>
  )
}

/** The sections whose rows are the machine's: the agents it runs, the plans they use. */
const MACHINE_ROWS: ReadonlySet<SettingsPlace> = new Set(['agents', 'usage'])
/** The phases in which no answer is coming: the page says why, never a skeleton. */
const DOWN: ReadonlySet<Phase> = new Set(['missing', 'failed', 'stopped'])

/** Whether the section `at` waits for its rows: the machine's before it has answered, the
 *  account's before it was read; a machine that is down waits for nothing. */
export function sectionWaits(at: SettingsPlace, state: ViewState, reached: boolean): boolean {
  if (DOWN.has(state.connection.phase)) return false
  if (MACHINE_ROWS.has(at)) return !reached
  return at === 'account' && !accountRead(state.account)
}

/** A section's page body: its waiting rows while `waits`, then what it holds, fading in where
 *  they stood (only where they stood: a page here at once is drawn at once), its groups 32px
 *  apart as the page's own (`prefs.css`). Keyed by section. */
export function SectionBody(props: { readonly waits: boolean; readonly children: ReactNode }) {
  const arrive = useArrives(props.waits)
  const className = arrive === undefined ? 'lx-settings-body' : `lx-settings-body ${arrive}`
  return props.waits ? <SettingsWaiting /> : <div className={className}>{props.children}</div>
}
