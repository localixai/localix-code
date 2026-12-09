/**
 * The event center on VS Code's own surfaces (stable API only): a progress event runs under
 * `window.withProgress` (a notification with its share and a Cancel where the work can stop, or
 * the status bar's window for quiet background work, or another place such as Source Control), a
 * done or failed event is one message with its buttons (a failure as an error, or a warning
 * when the person's own request was refused), and an attention event, which a person has to
 * be told of while a chat is on screen, is an information message with its button. Each event is
 * shown once (`once`), and nothing here is modal. What waits while no chat is shown is the
 * badge's (`attention.ts`).
 */
import type {
  AttentionEvent,
  CenterEvent,
  ProgressEvent,
  Seen,
  SettledEvent,
} from '@localix-code/core'
import { increment, once, shareOf } from '@localix-code/core'
import * as vscode from 'vscode'

type Show = (text: string, ...labels: string[]) => Thenable<string | undefined>

/** The message of each level: one table over the levels an event can have. */
const MESSAGES: Readonly<Record<'info' | 'warning' | 'error', Show>> = {
  info: (text, ...labels) => vscode.window.showInformationMessage(text, ...labels),
  warning: (text, ...labels) => vscode.window.showWarningMessage(text, ...labels),
  error: (text, ...labels) => vscode.window.showErrorMessage(text, ...labels),
}

/** Moves a running piece of work: `share` 0 to 100 when it knows (else only the words change). */
export type Report = (share: number | null, detail?: string) => void

export interface Work {
  readonly location?: vscode.ProgressLocation
}

const textOf = (event: CenterEvent): string =>
  event.detail === null ? event.title : `${event.title}: ${event.detail}`

export class NativeCenter {
  private seen: Seen = new Set()

  /**
   * Runs `task` under a progress of VS Code's own, `event`'s title with the share and the words
   * the task reports. A cancellable event gets a Cancel in a notification, and `token` says it
   * was pressed.
   */
  work<T>(
    event: ProgressEvent,
    task: (report: Report, token: vscode.CancellationToken) => Promise<T>,
    where: Work = {},
  ): Thenable<T> {
    this.seen = once(this.seen, event).seen
    const location = where.location ?? vscode.ProgressLocation.Notification
    const cancellable = event.cancellable && location === vscode.ProgressLocation.Notification
    return vscode.window.withProgress({ location, title: event.title, cancellable }, (p, token) => {
      let last: number | null = event.share === null ? null : shareOf(event.share)
      const report: Report = (share, detail) => {
        const step = increment(last, share)
        if (share !== null) last = Math.max(last ?? 0, shareOf(share))
        p.report({
          ...(step > 0 ? { increment: step } : {}),
          ...(detail ? { message: detail } : {}),
        })
      }
      return task(report, token)
    })
  }

  /** Shows a done, failed or attention event once; the `id` of the button pressed, or null. */
  async show(event: SettledEvent | AttentionEvent): Promise<string | null> {
    const told = once(this.seen, event)
    this.seen = told.seen
    if (!told.show) return null
    const level = 'level' in event ? event.level : 'info'
    const labels = event.actions.map((action) => action.label)
    const picked = await MESSAGES[level](textOf(event), ...labels)
    return event.actions.find((action) => action.label === picked)?.id ?? null
  }

  /** The person came back to a chat: what was told may be told again. */
  forget(): void {
    this.seen = new Set()
  }
}
