/**
 * What the workspace hands its own pages of the host's (`Slots`): the offer of agents, the keeper,
 * the app's Settings, the agents' window, the machines, what a new chat shows with no machine and
 * the window's stack of layers; and the lab's tip page, opened the app's way.
 */
import type { ViewState } from '@localix-code/contracts'

import type { AppSettings } from '../home/settings-app.tsx'
import { SUPPORT_URL } from '../home/settings-app.tsx'
import type { Slots } from '../slots.tsx'
import type { ReactNode } from 'react'

import type { Keeper } from '../home/keeper.ts'
import type { MachinesSlot } from '../machines/machine-list.ts'
import type { PageStore } from '../page/store.ts'

/** What of the workspace's props its pages are handed. */
interface Offered {
  readonly agentsOffer?: ReactNode
  readonly keeper?: Keeper
  readonly app?: AppSettings
  readonly agentWindow?: true
  readonly machines?: MachinesSlot
  readonly noDaemon?: ReactNode
  readonly openProject?: ((path: string) => void) | undefined
}

/** The workspace's own pages' slots: the host's offer of agents and its keeper, where it has them,
 *  and the window's stack of layers its sheets and dialogs report themselves to (a phone's Back,
 *  `phone-layers.ts`). */
export const offerSlots = (props: Offered, useLayer: Slots['useLayer']): Slots => ({
  ...(useLayer ? { useLayer } : {}),
  ...(props.agentsOffer ? { agentsOffer: props.agentsOffer } : {}),
  ...(props.keeper ? { keeper: props.keeper } : {}),
  ...(props.app ? { app: props.app } : {}),
  ...(props.agentWindow ? { agentWindow: true } : {}),
  ...(props.machines ? { machines: props.machines } : {}),
  ...(props.noDaemon ? { noDaemon: props.noDaemon } : {}),
  ...(props.openProject ? { openProject: props.openProject } : {}),
})

/**
 * The lab's tip page outside the app: through the app's own opener where it has one (a shell's
 * window opens no browser by itself), else a tab of the person's browser.
 */
export function supportOf(app: AppSettings | undefined): void {
  if (app) app.open(SUPPORT_URL)
  else window.open(SUPPORT_URL, '_blank', 'noopener,noreferrer')
}

/** The computer in the foot, by its name; pressed, Settings on the machine in use (or the
 *  computers list when no computer is connected). */
export const daemonOf = (
  store: PageStore,
  view: ViewState,
  machine?: string,
  openMachines?: () => void,
) => {
  const missing = view.connection.phase === 'missing'
  return {
    name: missing ? (machine ?? 'No Computer') : (view.system?.name ?? machine ?? 'This Computer'),
    open: () =>
      missing && openMachines ? openMachines() : store.receive({ type: 'show', screen: 'daemon' }),
  }
}
