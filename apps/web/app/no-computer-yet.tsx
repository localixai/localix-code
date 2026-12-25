/**
 * The window of an account with no computer, in a browser and in the phone's app: Add Your Computer
 * in its new chat (`AddComputer`). Shown again, the list is read, and a computer that came opens the
 * page anew onto it.
 */
import { followReturns } from '@localix-code/runtime'
import type { AppSettings } from '@localix-code/ui'
import { AddComputer } from '@localix-code/ui'
import { useEffect } from 'react'

import type { Opened } from '../src/host/account-gate.ts'
import { NoMachine } from './no-machine.tsx'
import type { noneParts } from './no-machine.tsx'

export function NoComputerYet(props: {
  readonly parts: ReturnType<typeof noneParts>
  readonly opened: Opened
  /** Whether Localix Code is on this computer already. */
  readonly installed: boolean
  /** What the host's app adds to Settings of its own. */
  readonly app?: AppSettings
}) {
  useEffect(
    () =>
      followReturns(window, () => {
        void props.opened.session.computers().then(
          (found) => found !== 'ended' && found.length > 0 && location.reload(),
          () => undefined,
        )
      }),
    [props.opened],
  )
  return (
    <NoMachine
      parts={props.parts}
      ways={<AddComputer installed={props.installed} />}
      {...(props.app ? { app: props.app } : {})}
    />
  )
}
