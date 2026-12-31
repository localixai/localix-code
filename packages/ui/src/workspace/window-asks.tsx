/**
 * What a desktop's window asks over itself, one at a time as each comes: a terminal asked for on a
 * computer that gives this device no shell (`shell-off.tsx`), a device asking the person for what
 * its grant leaves to them (`home/access-ask.tsx`), and its first steps (`first-run/first-steps.tsx`), once the start has its
 * agent. The window's foot draws them; a phone's window has the first steps alone.
 */
import type { ViewState } from '@localix-code/contracts'

import { FirstSteps } from '../first-run/first-steps.tsx'
import { AccessAsks } from '../home/access-ask.tsx'
import { ShellOffFor } from './shell-off.tsx'

export function WindowAsks(props: {
  readonly view: {
    readonly connection: Pick<ViewState['connection'], 'device'>
    readonly devices: ViewState['devices']
    readonly system: ViewState['system']
    /** The computer has its agent, or was not to be asked for one: a first start is over. */
    readonly settled: boolean
  }
  /** Puts the shell's dialog away while a terminal asked for is off; null otherwise. */
  readonly shellOff: (() => void) | null
}) {
  const { view } = props
  return (
    <>
      <ShellOffFor close={props.shellOff} view={view} />
      <AccessAsks devices={view.devices} machine={view.system?.name ?? 'this computer'} />
      {view.settled ? <FirstSteps here="desktop" /> : null}
    </>
  )
}
