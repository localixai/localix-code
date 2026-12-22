/**
 * What the sheet of where the person works (`where-sheet.tsx`) does with the account's computers:
 * the computers as rows (the host's list with the account's), a computer's own page, the switch
 * to another, and leaving the sheet for what was chosen. Each first shuts the sheet and the
 * phone's drawer, so the history's layers are given back before the window turns.
 */
import type { ViewState } from '@localix-code/contracts'

import { askMachine } from '../home/settings-at.ts'
import type { MachineRow } from '../machines/machine-rows.ts'
import { machineRows, REACHED } from '../machines/machine-rows.ts'
import { usePlaces, useSlots } from '../slots.tsx'
import { useCloseDrawer } from './crumbs-face.ts'
import type { CrumbsProps } from './crumbs-props.ts'
import { afterBack } from './phone-back.ts'
import { closeWhere, openWhere } from './where.ts'

/** The computers as rows: the host's list with the account's, or the crumbs' own where the host
 *  gives no list. */
export function useMachineRows(
  props: CrumbsProps,
  devices: ViewState['account']['devices'],
): readonly MachineRow[] {
  const slot = useSlots().machines
  const list = slot?.list ?? props.servers.map((each) => ({ ...each, way: 'direct' as const }))
  const current = slot?.current ?? props.server ?? ''
  return machineRows(list, devices, current, Date.now())
}

/** The computer in use, by the host's word or the crumbs'. */
export function useCurrentMachine(props: CrumbsProps): string | null {
  return useSlots().machines?.current ?? props.server
}

/** Runs `run` with the sheet and the phone's drawer shut, once their history is given back. */
export function useLeaveWhere(): (run: () => void) => void {
  const closeDrawer = useCloseDrawer()
  return (run) => {
    closeWhere()
    if (!closeDrawer) return run()
    closeDrawer()
    afterBack(run)
  }
}

/** Opens a computer's own page: the one in use's (`daemon`), another's by its id. */
export function useMachineDetails(props: CrumbsProps): (row: MachineRow, current: boolean) => void {
  const places = usePlaces()
  const leave = useLeaveWhere()
  return (row, current) =>
    leave(() => {
      if (places === null) {
        props.manageServers?.()
        return
      }
      places.page(current ? 'daemon' : 'machines')
      if (!current) askMachine(row.id)
    })
}

/** Turns the window to another computer and opens the sheet again on its projects; one out of
 *  reach shows its own page instead; the one in use does nothing. */
export function useSwitchMachine(
  props: CrumbsProps,
): (row: MachineRow, current: string | null) => void {
  const details = useMachineDetails(props)
  const leave = useLeaveWhere()
  return (row, current) => {
    if (row.id === current) return
    if (!REACHED[row.status]) {
      details(row, false)
      return
    }
    leave(() => {
      props.pickServer(row.id)
      openWhere()
    })
  }
}
