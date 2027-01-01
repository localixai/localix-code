/**
 * What Localix Wing needs of the system, a row each: to read other apps, which nothing works
 * without, and to see the screen, for a picture of a window. The system asks for each in
 * its own settings, by Localix Code's name, and says when it is given (`wing-on.ts`).
 */
import { SettingsRow } from '@localix-code/ui-kit'
import { useEffect } from 'react'

import { Button } from '../controls/button.tsx'
import type { WingState } from './wing-on.ts'
import { allowWing, watchLeaves } from './wing-on.ts'
import type { SpotLeaves } from './wing-port.ts'

/** Each by the system's own name for it, which the person looks for in its settings. */
const WORDS = {
  reads: {
    label: 'Accessibility',
    hint: 'To read what you are at and put the answer there.',
  },
  sees: {
    label: 'Screen Recording',
    hint: 'For a picture of a window. It can wait.',
  },
} as const satisfies { readonly [L in keyof SpotLeaves]: unknown }

function LeaveRow(props: { readonly what: keyof SpotLeaves; readonly has: boolean }) {
  const { what, has } = props
  return (
    <SettingsRow label={WORDS[what].label} hint={WORDS[what].hint} inline>
      {has ? (
        <span className="lx-setting-value">Allowed</span>
      ) : (
        <Button onClick={() => allowWing(what)} aria-label={`Allow ${WORDS[what].label}`}>
          Allow…
        </Button>
      )}
    </SettingsRow>
  )
}

/** Both of them; `missing`, only what Wing does not have. */
export function WingLeaves(props: { readonly wing: WingState; readonly missing?: boolean }) {
  const { there } = props.wing
  useEffect(() => watchLeaves(), [])
  const shown = (['reads', 'sees'] as const).filter((what) => !(props.missing && there[what]))
  return (
    <>
      {shown.map((what) => (
        <LeaveRow key={what} what={what} has={there[what]} />
      ))}
    </>
  )
}
