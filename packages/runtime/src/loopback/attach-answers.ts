/**
 * The page's answers to attaching (`attach`, the composer's paper clip; `attach.file`, a file
 * dropped or pasted, its bytes in base64): the files of the device the page runs on, picked with
 * its own chooser, made parts through localixd (`attach.ts`) and put into the draft in order. The
 * files that could not go are said by the host, in the person's words, with why.
 */
import type { AttachKind, DraftPart, HostMessage } from '@localix-code/contracts'

import type { HostIntents } from '../intent-router.ts'
import type { Request } from '../daemon-files.ts'
import type { Log } from '../log.ts'
import { logFailure } from '../log.ts'
import { bytesOf, missedText, partsOf } from './attach.ts'

/** A file of the device, read whole. */
export interface PickedFile {
  readonly name: string
  readonly bytes: Uint8Array
}

export interface AttachAnswerDeps {
  readonly request: Request
  readonly post: (message: HostMessage) => void
  readonly log: Log
  /** The device's own chooser, opened from the tap that asked; empty when it was closed. */
  readonly pick: (kind?: AttachKind) => Promise<readonly PickedFile[]>
  /** Says what did not go to the person, where they are (over the composer, `said`). */
  readonly said: (text: string) => void
  /** A stamp that keeps two attachments of one name apart. */
  readonly stamp?: () => string
}

const stampNow = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function attachAnswers(
  deps: AttachAnswerDeps,
): Required<Pick<HostIntents, 'attach' | 'attach.file'>> {
  const { log } = deps
  const made = { request: deps.request, log, stamp: deps.stamp ?? stampNow }
  const insert = (parts: readonly DraftPart[]): void => {
    if (parts.length > 0) deps.post({ type: 'insert', parts })
  }
  const attached = ({ parts, missed }: Awaited<ReturnType<typeof partsOf>>): void => {
    insert(parts)
    if (missed.length === 0) return
    const text = missedText(missed)
    log.warn(text)
    deps.said(text)
  }
  const attach = (files: readonly PickedFile[], what: string): Promise<void> =>
    partsOf(made, files).then(attached).catch(logFailure(log, what))
  return {
    attach: (_view, intent) =>
      void deps
        .pick(intent.kind ?? undefined)
        .then((files) => attach(files, 'attaching files'))
        .catch(logFailure(log, 'picking files')),
    'attach.file': (_view, intent) => {
      let bytes: Uint8Array
      try {
        bytes = bytesOf(intent.data)
      } catch (error) {
        logFailure(log, `reading ${intent.name}`)(error)
        deps.said(`Could not read ${intent.name}.`)
        return
      }
      void attach([{ name: intent.name, bytes }], `attaching ${intent.name}`)
    },
  }
}
