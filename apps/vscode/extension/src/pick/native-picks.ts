/**
 * The page's `pick` intents answered with the editor's own quick pick, built from the host's
 * copy of the view state: one option's values, of a session or of the new chat
 * (`option-target.ts`; the core's ops update the pages), the other options (each opening its own
 * pick, a boolean toggled at once), a new chat's harness or folder (answered with `picked`, null
 * when dismissed). A row that cannot be picked (a harness that is not ready) keeps the pick open.
 */
import type {
  CoreIntent,
  HostMessage,
  Intent,
  OptionView,
  PickWhat,
  SessionId,
  ViewId,
  ViewState,
} from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { logFailure } from '@localix-code/runtime'
import type { HarnessIcons } from './harness-icons.ts'
import type { OptionTarget } from './option-target.ts'
import { optionTarget } from './option-target.ts'
import type { PickRow } from './pick-rows.ts'
import {
  folderRows,
  harnessRows,
  optionPlaceholder,
  optionRows,
  otherOptionRows,
} from './pick-rows.ts'

type PickIntent = Extract<Intent, { readonly type: 'pick' }>

export interface PickPorts {
  readonly state: () => ViewState
  readonly toCore: (view: ViewId, intent: CoreIntent) => void
  readonly answer: (view: ViewId, message: HostMessage) => void
  readonly icons: HarnessIcons
  readonly log: Log
}

interface Item extends vscode.QuickPickItem {
  readonly row: PickRow
}

type ItemIcon =
  | vscode.Uri
  | vscode.ThemeIcon
  | { readonly light: vscode.Uri; readonly dark: vscode.Uri }

function itemOf(row: PickRow, icon: ItemIcon | null): Item {
  if (row.separator) return { row, label: row.label, kind: vscode.QuickPickItemKind.Separator }
  const iconPath = row.current ? new vscode.ThemeIcon('check') : icon
  return {
    row,
    label: row.label,
    description: row.description,
    ...(iconPath === null ? {} : { iconPath }),
  }
}

/** Shows the rows; the picked row's value, or undefined when dismissed. */
function showRows(
  items: readonly Item[],
  placeholder: string,
): Promise<string | boolean | undefined> {
  const pick = vscode.window.createQuickPick<Item>()
  pick.items = items
  pick.placeholder = placeholder
  pick.matchOnDescription = true
  const current = items.find((item) => item.row.current)
  if (current !== undefined) pick.activeItems = [current]
  return new Promise((resolve) => {
    let picked: string | boolean | undefined
    pick.onDidAccept(() => {
      const value = pick.selectedItems[0]?.row.value ?? null
      if (value === null) return
      picked = value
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

  pick(view: ViewId, intent: PickIntent): void {
    const run = this.handlers[intent.what]
    void run(view, intent).catch(logFailure(this.ports.log, `the ${intent.what} picker`))
  }

  private readonly handlers: Readonly<
    Record<PickWhat, (view: ViewId, intent: PickIntent) => Promise<void>>
  > = {
    option: async (view, intent) => {
      const target = this.target(intent.session)
      const option = target?.options.find((entry) => entry.id === intent.option)
      if (target === null || option === undefined) {
        this.ports.log.warn(`a pick for option ${intent.option ?? '(none)'}, which is not offered`)
        return
      }
      await this.pickOption(view, target, option)
    },
    options: async (view, intent) => {
      const target = this.target(intent.session)
      if (target === null) return
      const chosen = await showRows(
        otherOptionRows(target.options).map((row) => itemOf(row, null)),
        `Options for ${target.subject}`,
      )
      const option = target.options.find((entry) => entry.id === chosen)
      if (option === undefined) return
      if (typeof option.value === 'boolean') {
        this.ports.toCore(view, target.intent(option.id, !option.value))
      } else await this.pickOption(view, target, option)
    },
    harness: async (view, intent) => {
      const { harnesses } = this.ports.state().connection
      const rows = harnessRows(harnesses)
      const items = await Promise.all(
        rows.map(async (row) => {
          const icon = harnesses.find((harness) => harness.id === row.harness)?.icon ?? null
          return itemOf(row, await this.ports.icons.icon(row.harness ?? '', icon))
        }),
      )
      const chosen = await showRows(items, 'Agent for the new chat')
      this.answer(view, intent.request, chosen)
    },
    folder: async (view, intent) => {
      const rows = folderRows(this.ports.state().workspace.folders)
      const chosen = await showRows(
        rows.map((row) => itemOf(row, new vscode.ThemeIcon('folder'))),
        'Folder for the new chat',
      )
      this.answer(view, intent.request, chosen)
    },
  }

  private answer(view: ViewId, request: number, chosen: string | boolean | undefined): void {
    const value = typeof chosen === 'string' ? chosen : null
    this.ports.answer(view, { type: 'picked', request, value })
  }

  /** One option's values in a pick; the choice, when it changes anything, goes to the core. */
  private async pickOption(view: ViewId, target: OptionTarget, option: OptionView): Promise<void> {
    const items = await Promise.all(
      optionRows(option).map(async (row) => itemOf(row, await this.harnessIcon(row.harness))),
    )
    const chosen = await showRows(items, optionPlaceholder(option, target.subject))
    if (chosen === undefined || chosen === option.value) return
    this.ports.toCore(view, target.intent(option.id, chosen))
  }

  /** A harness's icon for the row that stands for it; none for other rows. */
  private async harnessIcon(id: string | undefined): Promise<ItemIcon | null> {
    if (id === undefined) return null
    const harness = this.ports.state().connection.harnesses.find((entry) => entry.id === id)
    return harness === undefined ? null : this.ports.icons.icon(id, harness.icon)
  }

  private target(session: SessionId | null): OptionTarget | null {
    const target = optionTarget(this.ports.state(), session)
    if (target === null)
      this.ports.log.warn(`a pick for session ${session ?? ''}, which is not open here`)
    return target
  }
}
