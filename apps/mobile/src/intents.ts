/**
 * What the phone answers its own way over the shared page intents (the runtime's `pageIntents`):
 * files of the phone are attached through localixd (`attach.ts`), picked with the system's chooser
 * or dropped, and a message going plays a haptic. A phone reads nothing of its own into a prompt
 * (no editor, terminal or Git here), so only text and images go. A problem offers Retry and
 * Settings (back to the connection): localixd is installed and started by the person on a phone
 * for now, so there is nothing to install and no log to show.
 */
import type { DraftPart, ViewId } from '@localix-code/contracts'
import type { HostIntents, Log, PageIntentDeps } from '@localix-code/runtime'
import { logFailure, pageActions, pageIntents, pageReaders } from '@localix-code/runtime'

import { bytesOf, missedText, partsOf, pickFiles } from './attach.ts'
import { feel } from './haptics.ts'
import { tell } from './toast.tsx'

export interface PhoneIntentDeps extends Omit<PageIntentDeps, 'readers' | 'own' | 'actions'> {
  /** Back to the connection's settings. */
  readonly settings: () => void
}

/** A phone reads nothing of its own into a prompt: only text and images go. */
export const phoneReaders = (log: Log) => pageReaders(log)

/** The problem's actions a phone draws: Retry, and Settings back to the connection. */
export const PHONE_DAEMON_ACTIONS = pageActions({ settings: () => undefined })

export function phoneIntents(deps: PhoneIntentDeps, view: ViewId): HostIntents {
  const { log, post } = deps
  const attachDeps = {
    request: deps.request,
    log,
    stamp: () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  }
  const insert = (parts: readonly DraftPart[]): void => {
    if (parts.length > 0) post({ type: 'insert', parts })
  }
  /** Files that did not go are told to the person and kept in the log. */
  const said = (text: string): void => {
    log.warn(text)
    tell(text)
    feel('error')
  }
  const attached = ({ parts, missed }: Awaited<ReturnType<typeof partsOf>>): void => {
    insert(parts)
    if (missed.length > 0) said(missedText(missed))
  }
  return pageIntents(
    {
      ...deps,
      actions: { settings: deps.settings },
      own: (shared) => ({
        attach: () =>
          void pickFiles()
            .then((files) => partsOf(attachDeps, files))
            .then(attached)
            .catch(logFailure(log, 'attaching files')),
        'attach.file': (_view, intent) =>
          void partsOf(attachDeps, [{ name: intent.name, bytes: bytesOf(intent.data) }])
            .then(attached)
            .catch(logFailure(log, `attaching ${intent.name}`)),
        prompt: (from, intent) => {
          feel('send')
          return shared.prompt(from, intent)
        },
      }),
    },
    view,
  )
}
