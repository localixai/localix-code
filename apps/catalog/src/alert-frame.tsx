/**
 * The line over the composer (`dock/alert-line.tsx`) in each of its tones, as a narrow panel holds
 * it (`?control=alerts`): its words wrap to as many lines as they need, never cut or scrolled
 * away, and its action and × stay whole at its end.
 */
import { AlertLine } from '@localix-code/ui/catalog'

import { Specimen, Specimens } from './specimen.tsx'

const none = () => undefined

export function Alerts() {
  return (
    <Specimens>
      <Specimen name="An error with its action">
        <AlertLine
          alert={{
            tone: 'error',
            icon: 'warn',
            text: 'No coding agent runs on this computer yet.',
            aside: null,
            action: { label: 'Add Agent…', run: none },
            hide: null,
          }}
        />
      </Specimen>
      <Specimen name="An offer with what it waits for">
        <AlertLine
          alert={{
            tone: 'offer',
            icon: 'shield',
            text: 'Claude Code is not signed in',
            aside: 'sign in where it runs',
            action: { label: 'Sign In', run: none },
            hide: null,
          }}
        />
      </Specimen>
      <Specimen name="A warning that can be hidden">
        <AlertLine
          alert={{
            tone: 'warning',
            icon: 'clock',
            text: 'You have used 92% of your weekly limit',
            aside: 'Resets on Monday at 09:00',
            action: { label: 'Details', run: none },
            hide: none,
          }}
        />
      </Specimen>
    </Specimens>
  )
}
