/**
 * The status bar item: the core's `status` drawn by `statusText`, the theme's warning or error
 * background when it asks for attention (a waiting question, a plan limit at 80 % or 95 %), and
 * a Markdown tooltip with every harness's plan windows and the active chat's context and cost,
 * read from the host's copy of the view state; a click focuses the chat.
 */
import type { HarnessId, ViewState } from '@localix-acp/contracts'
import type { StatusView } from '@localix-acp/core'
import * as vscode from 'vscode'

import type { Tone } from './status-text.ts'
import { statusText } from './status-text.ts'
import { chatLine, usageMarkdown } from './usage-text.ts'

const BACKGROUNDS: Readonly<Record<Tone, vscode.ThemeColor | undefined>> = {
  normal: undefined,
  warning: new vscode.ThemeColor('statusBarItem.warningBackground'),
  error: new vscode.ThemeColor('statusBarItem.errorBackground'),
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
  return `Localix ACP Client ${client}${daemon === null ? '' : ` · localixd ${daemon.version}`}`
}

export function createStatusBar(
  focusCommand: string,
  state: () => ViewState,
  clientVersion: string,
): {
  readonly item: vscode.StatusBarItem
  readonly show: (status: StatusView) => void
} {
  const item = vscode.window.createStatusBarItem(
    'localix.status',
    vscode.StatusBarAlignment.Right,
    100,
  )
  item.name = 'Localix ACP'
  item.command = focusCommand
  const show = (status: StatusView): void => {
    const view = state()
    const names = (harness: HarnessId): string =>
      view.connection.harnesses.find((entry) => entry.id === harness)?.name ?? harness
    const text = statusText(status, status.plans, names)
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
    item.backgroundColor = BACKGROUNDS[text.tone]
    item.show()
  }
  return { item, show }
}
