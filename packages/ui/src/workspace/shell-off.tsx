/**
 * Said when a terminal is asked for and the machine's grant for this device names no shell
 * (`terminals.shell`, S1 of localixd: no built-in grant gives one, so a device that reaches the
 * machine through the account may work with its agents but not open a shell until the machine
 * allows it). The window's one dialog as a story (the app's picture in motion), with the one
 * command that allows it, run on that machine, and Copy. The app changes no grant itself: a shell on a machine is its owner's to allow there.
 */
import type { ViewState } from '@localix-code/contracts'

import { CopyCommand } from '../controls/copy-command.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'

/** The command that allows this device a shell on the machine. */
export const allowShell = (device: string | null): string =>
  `localixd devices allow ${device ?? '<this device>'} terminals.shell`

export function ShellOff(props: {
  readonly device: string | null
  readonly machine: string
  readonly close: () => void
}) {
  return (
    <Dialog
      open
      tone="neutral"
      icon="terminal"
      title="Terminals Are Off on This Device"
      detail={`${props.machine} lets this device work with its agents, not open a shell. To allow one, run this in a terminal on ${props.machine}.`}
      yes="Done"
      solo
      picture={<ProductPicture product="desktop" size="hero" live />}
      onYes={props.close}
      onClose={props.close}
      body={<CopyCommand command={allowShell(props.device)} label="Copy" />}
    />
  )
}

/** The dialog while a terminal asked for is said to be off (`close`), for the machine in use. */
export function ShellOffFor(props: {
  readonly close: (() => void) | null
  readonly view: {
    readonly connection: Pick<ViewState['connection'], 'device'>
    readonly system: ViewState['system']
  }
}) {
  if (props.close === null) return null
  const { view } = props
  return (
    <ShellOff
      device={view.connection.device ?? null}
      machine={view.system?.name ?? 'This computer'}
      close={props.close}
    />
  )
}
