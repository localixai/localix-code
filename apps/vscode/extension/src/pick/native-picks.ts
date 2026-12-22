/**
 * The page's `pick` intent answered with the editor's own quick pick: the new chat's folder, from
 * the workspace's in the host's copy of the view state, answered with `picked` (null when
 * dismissed).
 */
import type { HostMessage, Intent, ViewId, ViewState } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { logFailure } from '@localix-code/runtime'
import type { PickRow } from './pick-rows.ts'
import { folderRows } from './pick-rows.ts'

type PickIntent = Extract<Intent, { readonly type: 'pick' }>

export interface PickPorts {
  readonly state: () => ViewState
  readonly answer: (view: ViewId, message: HostMessage) => void
  readonly log: Log
}

interface Item extends vscode.QuickPickItem {
  readonly row: PickRow
}

const itemOf = (row: PickRow): Item => ({
  row,
  label: row.label,
  description: row.description,
  iconPath: new vscode.ThemeIcon('folder'),
})

/** Shows the rows; the picked row's value, or null when dismissed. */
function showRows(items: readonly Item[], placeholder: string): Promise<string | null> {
  const pick = vscode.window.createQuickPick<Item>()
  pick.items = items
  pick.placeholder = placeholder
  pick.matchOnDescription = true
  return new Promise((resolve) => {
    let picked: string | null = null
    pick.onDidAccept(() => {
      const row = pick.selectedItems[0]?.row
      if (row === undefined) return
      picked = row.value
      pick.hide()
    })
    pick.onDidHide(() => {
      pick.dispose()
      resolve(picked)
    })
    pick.show()
  })
}

export class NativePicks {
  constructor(private readonly ports: PickPorts) {}

  pick(view: ViewId, { request }: PickIntent): void {
    const rows = folderRows(this.ports.state().workspace.folders)
    void showRows(rows.map(itemOf), 'Folder for the new chat')
      .then((value) => this.ports.answer(view, { type: 'picked', request, value }))
      .catch(logFailure(this.ports.log, 'the folder picker'))
  }
}
