/**
 * What the install and the updates of localixd say, on Obsidian's surfaces: an event is a notice
 * with its buttons, shown once, and stays until it is answered when there is something to press.
 * Work under way needs none of its own: the chat's page tells each step where the chat will be.
 */
import type { AttentionEvent, SettledEvent } from '@localix-code/core'
import { once } from '@localix-code/core'
import type { Seen } from '@localix-code/core'
import type { DaemonCenter } from '@localix-code/local-daemon'
import type { App } from 'obsidian'
import { ConfirmationModal, Notice } from 'obsidian'

/** A notice with nothing to press goes by itself after this. */
const PLAIN_MS = 6000

/** What the chat's page asks itself, where the chat will be: the install, with its button. */
const ASKED_BY_PAGE = new Set(['localixd-install-ask'])

type Told = SettledEvent | AttentionEvent

/** Shows `event`; the pressed button's id, or null once it is gone. */
function notice(event: Told): Promise<string | null> {
  return new Promise((resolve) => {
    const words = event.detail === null ? event.title : `${event.title}: ${event.detail}`
    const content = createFragment()
    content.createDiv({ text: words })
    const shown = new Notice(content, event.actions.length > 0 ? 0 : PLAIN_MS)
    if (event.actions.length === 0) return resolve(null)
    const row = shown.messageEl.createDiv({ cls: 'localix-notice-actions' })
    for (const { id, label } of event.actions) {
      row.createEl('button', { text: label }).addEventListener('click', () => resolve(id))
    }
    // A press anywhere on a notice takes it away.
    shown.containerEl.addEventListener('click', () => resolve(null))
  })
}

export function obsidianCenter(): DaemonCenter {
  let seen: Seen = new Set()
  return {
    show: async (event) => {
      if (ASKED_BY_PAGE.has(event.id)) return null
      const told = once(seen, event)
      seen = told.seen
      return told.show ? notice(event) : null
    },
    work: (_event, task) => task(() => undefined, new AbortController().signal),
  }
}

/** Asks before ours is installed in place of the localixd found; whether the person agreed. */
export function askOurs(app: App, link: string): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = new ConfirmationModal(app)
    modal.setTitle('Install localixd?')
    modal.setContent(
      `It goes into ~/.localixd, and ${link} will point at it. This plugin will use it even when another localixd comes first on your PATH.`,
    )
    modal.addButton((button) =>
      button
        .setButtonText('Install')
        .setCta()
        .onClick(() => resolve(true)),
    )
    modal.addCancelButton()
    modal.setCloseCallback(() => resolve(false))
    modal.open()
  })
}
