/**
 * "Add Context…": the editor's own quick pick over the same levels as the `@` list. The top
 * shows open editors, context, the kinds to browse (Files & Folders, Symbols, Git, Chats,
 * GitHub…) and an image from disk, in sections; a row that leads somewhere opens its level (by
 * Enter when it attaches nothing, else by its arrow button), the title shows the crumbs, and the
 * Back button returns. Typing searches the level shown; a newer search cancels the older.
 */
import type { Crumb, DraftPart, Suggestion } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { ProjectFiles } from '../project/project-files.ts'
import { pickAttachments } from '../attach/pick-files.ts'
import type { Log } from '@localix-code/runtime'
import type { Search } from '../mentions/queries.ts'
import { describeError } from '@localix-code/runtime'
import { bySection, ICONS } from './pick-sections.ts'

interface Row extends vscode.QuickPickItem {
  readonly suggestion: Suggestion | null
  readonly image: boolean
}

const DRILL: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('chevron-right'),
  tooltip: 'Open',
}

const IMAGE_ROW: Row = {
  suggestion: null,
  image: true,
  label: 'Image from Disk…',
  iconPath: new vscode.ThemeIcon('file-media'),
  alwaysShow: true,
}

function rowOf(suggestion: Suggestion): Row {
  const both = suggestion.ref !== null && suggestion.scope !== null
  return {
    suggestion,
    image: false,
    label: suggestion.label,
    description: suggestion.detail,
    iconPath: new vscode.ThemeIcon(ICONS[suggestion.icon]),
    alwaysShow: true,
    ...(both ? { buttons: [DRILL] } : {}),
  }
}

const separator = (label: string): Row => ({
  suggestion: null,
  image: false,
  label,
  kind: vscode.QuickPickItemKind.Separator,
})

function itemsOf(results: readonly Suggestion[], top: boolean): Row[] {
  if (!top) return results.map(rowOf)
  return [
    ...bySection(results).flatMap(({ section, rows }) => [separator(section), ...rows.map(rowOf)]),
    separator('Image'),
    IMAGE_ROW,
  ]
}

const titleOf = (crumbs: readonly Crumb[]): string =>
  crumbs.length === 0
    ? 'Add Context'
    : `Add Context › ${crumbs.map((crumb) => crumb.label).join(' › ')}`

/** Shows the picker; resolves with what was picked, empty when it was dismissed. */
export function pickContext(
  search: Search,
  files: ProjectFiles,
  log: Log,
): Promise<readonly DraftPart[]> {
  const pick = vscode.window.createQuickPick<Row>()
  pick.title = 'Add Context'
  pick.placeholder = 'Search, or open a kind to browse it'
  pick.matchOnDescription = true
  const stack: (string | null)[] = []
  let scope: string | null = null
  let running: vscode.CancellationTokenSource | null = null

  const refresh = (text: string): void => {
    running?.cancel()
    const source = new vscode.CancellationTokenSource()
    running = source
    pick.busy = true
    void search(text, scope, source.token)
      .then((found) => {
        if (running !== source) return
        pick.items = itemsOf(found.results, scope === null && text.trim().length === 0)
        pick.title = titleOf(found.crumbs)
        pick.buttons = stack.length > 0 ? [vscode.QuickInputButtons.Back] : []
      })
      .catch((error: unknown) => log.warn(`context picker search: ${describeError(error)}`))
      .finally(() => {
        if (running === source) pick.busy = false
        source.dispose()
      })
  }
  const go = (next: string | null, back: boolean): void => {
    if (back) scope = stack.pop() ?? null
    else {
      stack.push(scope)
      scope = next
    }
    pick.value = ''
    refresh('')
  }

  return new Promise((resolve) => {
    let done = false
    const finish = (parts: Promise<readonly DraftPart[]>): void => {
      done = true
      pick.hide()
      void parts.then(resolve, (error: unknown) => {
        log.error(`attaching from the picker: ${describeError(error)}`)
        resolve([])
      })
    }
    pick.onDidChangeValue(refresh)
    pick.onDidTriggerButton(() => go(null, true))
    pick.onDidTriggerItemButton((event) => go(event.item.suggestion?.scope ?? null, false))
    pick.onDidAccept(() => {
      const row = pick.selectedItems[0]
      if (row === undefined) return
      if (row.image) return finish(pickAttachments(files, true))
      const suggestion = row.suggestion
      if (suggestion === null) return
      if (suggestion.ref === null) return go(suggestion.scope, false)
      finish(Promise.resolve([{ kind: 'ref', ref: suggestion.ref }]))
    })
    pick.onDidHide(() => {
      running?.cancel()
      pick.dispose()
      if (!done) resolve([])
    })
    pick.show()
    refresh('')
  })
}
