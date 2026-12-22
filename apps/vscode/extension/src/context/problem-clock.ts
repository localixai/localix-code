/**
 * When the editor's problems are of what the files hold now: the window's changes and its language
 * servers' words, followed for as long as it lives, and a wait until the ones have caught up with
 * the others (`fresh-parts.ts`).
 */
import * as vscode from 'vscode'

import type { Heard } from './fresh-parts.ts'
import { waitLeft } from './fresh-parts.ts'

/** Follows the changes and the servers' words for as long as the window lives. */
export class ProblemClock {
  private heard: Heard = { changed: -Infinity, spoke: -Infinity }
  private waiting = new Set<() => void>()

  /** Starts listening. */
  register(): vscode.Disposable[] {
    const note = (what: Partial<Heard>): void => {
      this.heard = { ...this.heard, ...what }
      for (const look of this.waiting) look()
    }
    return [
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.contentChanges.length > 0) note({ changed: Date.now() })
      }),
      vscode.workspace.onDidOpenTextDocument(() => note({ changed: Date.now() })),
      vscode.languages.onDidChangeDiagnostics(() => note({ spoke: Date.now() })),
    ]
  }

  /** Until the problems are of what the files hold now (`waitLeft`). */
  current(asked: boolean): Promise<void> {
    return new Promise((done) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const look = (): void => {
        clearTimeout(timer)
        const left = waitLeft(this.heard, Date.now(), asked)
        if (left > 0) {
          timer = setTimeout(look, left)
          return
        }
        this.waiting.delete(look)
        done()
      }
      this.waiting.add(look)
      look()
    })
  }
}
