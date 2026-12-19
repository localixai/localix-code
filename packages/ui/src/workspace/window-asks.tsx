/**
 * What a desktop's window asks over itself, one at a time as each comes: a terminal asked for on a
 * computer that gives this device no shell (`shell-off.tsx`), a device asking the person for what
 * its grant leaves to them (`home/access-ask.tsx`), and the computer's remote access asked once,
 * its first run (`first-run/remote-step.tsx`, TERM-150). The window's foot draws them, which a
 * phone's window has none of.
 */
import type { ViewState } from '@localix-code/contracts'

import { RemoteStep } from '../first-run/remote-step.tsx'
import { AccessAsks } from '../home/access-ask.tsx'
import { ShellOffFor } from './shell-off.tsx'

export function WindowAsks(props: {
  readonly view: {
    readonly connection: Pick<ViewState['connection'], 'device'>
    readonly devices: ViewState['devices']
    readonly system: ViewState['system']
  }
  /** Puts the shell's dialog away while a terminal asked for is off; null otherwise. */
  readonly shellOff: (() => void) | null
}) {
  const { view } = props
  return (
    <>
      <ShellOffFor close={props.shellOff} view={view} />
      <AccessAsks devices={view.devices} machine={view.system?.name ?? 'this computer'} />
      <RemoteStep />
    </>
  )
}
