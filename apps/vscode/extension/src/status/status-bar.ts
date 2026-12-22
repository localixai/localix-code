/**
 * The status bar item: the core's `status` drawn by `statusText`, compact and quiet: no
 * background ever, its text in the theme's warning or error colour when it asks for attention (a
 * waiting question, a failed localixd, a plan limit at 80 % or 95 %), its words read out by
 * screen readers, and
 * a Markdown tooltip with every harness's plan windows and the active chat's context and cost,
 * read from the host's copy of the view state; a click focuses the chat.
 */
import type { HarnessId, ViewState } from '@localix-code/contracts'
import type { Held, StatusView } from '@localix-code/core'
import type { Level } from '@localix-code/view'
import * as vscode from 'vscode'

import { statusText } from './status-text.ts'
import { chatLine, usageMarkdown } from './usage-text.ts'

const COLORS: Readonly<Record<Level, vscode.ThemeColor | undefined>> = {
  normal: undefined,
  warning: new vscode.ThemeColor('editorWarning.foreground'),
  error: new vscode.ThemeColor('errorForeground'),
}

/** The open chat touched last (by the session list's time), the one whose usage the tip shows. */
function activeChatLine(state: ViewState): string | null {
  const open = state.sessions
    .filter((row) => state.open[row.id] !== undefined)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)[0]
  const session = open === undefined ? undefined : state.open[open.id]
  return session === undefined ? null : chatLine(session.title, session.usage)
}

/** The footer's versions: this extension's, and the daemon's once it greeted. */
function versionsLine(client: string, state: ViewState): string {
  const { daemon } = state.connection
  return `Localix Code ${client}${daemon === null ? '' : ` · localixd ${daemon.version}`}`
}

export function createStatusBar(
  focusCommand: string,
  state: () => ViewState,
  clientVersion: string,
): {
  readonly item: vscode.StatusBarItem
  readonly show: (status: StatusView, held: Held) => void
} {
  const item = vscode.window.createStatusBarItem(
    'localix.status',
    vscode.StatusBarAlignment.Right,
    100,
  )
  item.name = 'Localix Code'
  item.command = focusCommand
  const show = (status: StatusView, held: Held): void => {
    const view = state()
    const names = (harness: HarnessId): string =>
      view.connection.harnesses.find((entry) => entry.id === harness)?.name ?? harness
    const text = statusText(status, held)
    const chat = activeChatLine(view)
    const markdown = usageMarkdown({
      versions: versionsLine(clientVersion, view),
      summary: text.summary,
      plans: status.plans,
      names,
      chat,
      now: Date.now(),
    })
    const tooltip = new vscode.MarkdownString(markdown, true)
    item.text = text.text
    item.tooltip = tooltip
    item.color = COLORS[text.tone]
    item.accessibilityInformation = { label: `Localix Code: ${text.label}` }
    item.show()
  }
  return { item, show }
}
