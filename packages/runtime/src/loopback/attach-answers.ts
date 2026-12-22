/**
 * The page's answers to attaching (`attach`, the composer's +; `attach.file`, a file dropped,
 * pasted or shared, its bytes in base64; `attach.cancel`): the files of the device the page runs on, picked with
 * its own chooser, made parts through localixd (`attach.ts`) and put into the draft. Each shows in
 * the composer from the moment it is picked (`attaching`): they go one after another, so each
 * one's progress is its own, and it is what the computer has taken of it (`leaving`), never a
 * guess. A file goes into the draft as it arrives; one taken back never does. Those that could not
 * go are said by the host once all are through, in the person's words, with why.
 */
import type { AttachKind, Attaching, HostMessage } from '@localix-code/contracts'

import type { HostIntents } from '../intent-router.ts'
import type { Request } from '../daemon-files.ts'
import type { Log } from '../log.ts'
import { logFailure } from '../log.ts'
import type { Missed } from './attach.ts'
import { bytesOf } from '../base64.ts'
import { checkSize, missedOf, missedText, partOf } from './attach.ts'

/** A file of the device: what is known of it at once, and its bytes when asked. */
export interface PickedFile {
  readonly name: string
  readonly size: number
  readonly preview: Attaching['preview']
  readonly read: () => Promise<Uint8Array>
}

export interface AttachAnswerDeps {
  readonly request: Request
  readonly post: (message: HostMessage) => void
  readonly log: Log
  /** The device's own chooser, opened from the tap that asked; empty when it was closed. */
  readonly pick: (kind?: AttachKind) => Promise<readonly PickedFile[]>
  /** Says what did not go to the person, where they are (over the composer, `said`). */
  readonly said: (text: string) => void
  /** Hears how many bytes wait to go to the computer until the returned call; none, no progress
   *  but the end is told (a computer's own page, where a file goes at once). */
  readonly leaving?: (hear: (left: number) => void) => () => void
  /** A stamp that keeps two attachments of one name apart. */
  readonly stamp?: () => string
}

const stampNow = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** The least the progress moves before it is told again: a hundredth. */
const STEP = 0.01

/** The files on their way, told to the page whole at each change. */
function onTheWay(post: AttachAnswerDeps['post']) {
  let files: readonly Attaching[] = []
  const tell = (next: readonly Attaching[]) => {
    files = next
    post({ type: 'attaching', files })
  }
  return {
    add: (more: readonly Attaching[]) => tell([...files, ...more]),
    drop: (id: string) => tell(files.filter((file) => file.id !== id)),
    has: (id: string) => files.some((file) => file.id === id),
    change: (id: string, change: Partial<Attaching>) =>
      tell(files.map((file) => (file.id === id ? { ...file, ...change } : file))),
  }
}

/** Tells how much of one message went, from how much waits: the most that waited is its whole. */
function progress(tell: (sent: number) => void): (left: number) => void {
  let whole = 0
  let told = 0
  return (left) => {
    whole = Math.max(whole, left)
    const sent = whole === 0 ? 0 : 1 - left / whole
    if (sent - told < STEP) return
    told = sent
    tell(sent)
  }
}

export function attachAnswers(
  deps: AttachAnswerDeps,
): Required<Pick<HostIntents, 'attach' | 'attach.file' | 'attach.cancel'>> {
  const { log, leaving } = deps
  const made = { request: deps.request, log, stamp: deps.stamp ?? stampNow }
  const way = onTheWay(deps.post)
  let count = 0
  // One at a time over every pick: a second pick's files wait behind the first's.
  let last: Promise<unknown> = Promise.resolve()

  const send = async (id: string, file: PickedFile): Promise<Missed | null> => {
    if (!way.has(id)) return null
    const stop = leaving?.(progress((sent) => way.change(id, { sent })))
    try {
      checkSize(file.size)
      const part = await partOf(made, file.name, await file.read())
      if (!way.has(id)) return null
      const path = 'ref' in part && 'path' in part.ref ? part.ref.path : null
      way.change(id, { sent: 1, path })
      deps.post({ type: 'insert', parts: [part], attached: id })
      return null
    } catch (error) {
      return way.has(id) ? missedOf(file.name, error) : null
    } finally {
      stop?.()
      if (way.has(id)) way.drop(id)
    }
  }

  const attach = (files: readonly PickedFile[]): void => {
    if (files.length === 0) return
    const listed = files.map((file) => ({ file, id: `a${++count}` }))
    way.add(
      listed.map(({ file: { name, size, preview }, id }) => ({
        id,
        name,
        size,
        preview,
        sent: 0,
        path: null,
      })),
    )
    last = last
      .then(async () => {
        const missed: Missed[] = []
        for (const { file, id } of listed) {
          const failed = await send(id, file)
          if (failed) missed.push(failed)
        }
        if (missed.length === 0) return
        const text = missedText(missed)
        log.warn(text)
        deps.said(text)
      })
      .catch(logFailure(log, 'attaching files'))
  }

  return {
    attach: (_view, intent) =>
      void deps
        .pick(intent.kind ?? undefined)
        .then(attach)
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
      const read = () => Promise.resolve(bytes)
      attach([{ name: intent.name, size: bytes.length, preview: null, read }])
    },
    'attach.cancel': (_view, intent) => {
      if (way.has(intent.id)) way.drop(intent.id)
    },
  }
}
