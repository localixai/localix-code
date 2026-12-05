/**
 * Attaching a phone's files to a chat. The files are picked on the phone, but the agent runs where
 * localixd runs, so a picked file must reach that machine: an image small enough goes in the prompt
 * itself (an image part, as every host sends one), and any other file is written through localixd
 * into a folder of attachments there (as text, or as its bytes in base64) and attached as a file the
 * agent reads by its path, as a file dropped into the editor's chat is. A file too large for one
 * message to localixd is left out and said in the log.
 */
import type { DraftPart } from '@localix-code/contracts'
import type { Log } from '@localix-code/runtime'

import type { Request } from './files.ts'

/** The largest image sent as an image, as every host has it. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** The largest file written as bytes: base64 of it stays under localixd's 32 MiB a message. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024

/** Where attachments are written on localixd's machine: a folder of their own under `/tmp`. */
export const ATTACH_ROOT = '/tmp'
export const ATTACH_FOLDER = 'localix-attachments'

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** The image type of a file's name, by its extension; null for any other file. */
export function imageMime(name: string): string | null {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? null : (IMAGE_TYPES[name.slice(dot + 1).toLowerCase()] ?? null)
}

/** A name safe as one path segment: no separators, no leading dots, never empty. */
export function safeName(name: string): string {
  const plain = name.replace(/[/\\\0]/g, '_').replace(/^\.+/, '')
  return plain === '' ? 'attachment' : plain.slice(0, 120)
}

/** The bytes as base64, without a `data:` prefix. */
export function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(text)
}

/** The bytes of base64 text. */
export function bytesOf(data: string): Uint8Array {
  const text = atob(data)
  const bytes = new Uint8Array(text.length)
  for (let at = 0; at < text.length; at += 1) bytes[at] = text.charCodeAt(at)
  return bytes
}

/** The bytes as text when they are UTF-8 with no NUL, else null: localixd writes text only. */
export function textOf(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

export interface AttachDeps {
  readonly request: Request
  readonly log: Log
  /** A stamp that keeps two attachments of one name apart. */
  readonly stamp: () => string
}

/** What a file is written as: its text, or its bytes in base64. */
type Content = { readonly text: string } | { readonly data: string }

/** A file written into the attachments folder on localixd's machine; its absolute path. */
async function written(deps: AttachDeps, name: string, content: Content): Promise<string> {
  const folder = `${ATTACH_FOLDER}/${deps.stamp()}`
  await deps.request('_ai.localix/files/mkdir', { root: ATTACH_ROOT, path: folder })
  const path = `${folder}/${safeName(name)}`
  await deps.request('_ai.localix/files/write', { root: ATTACH_ROOT, path, ...content, base: null })
  return `${ATTACH_ROOT}/${path}`
}

/** localixd's answer to params it does not take: an older one has no `data` on a write. */
const INVALID_PARAMS = -32602

/** Why a file that is no text did not go, from a localixd that writes text alone. */
export const OLD_DAEMON =
  'this localixd writes text files only; a newer localixd takes PDFs and any other file'

/**
 * One file as a draft part: an image, or a file written on localixd's machine. Refused, with why
 * in its message, when it is over the largest file one message carries.
 */
export async function partOf(
  deps: AttachDeps,
  name: string,
  bytes: Uint8Array,
): Promise<DraftPart> {
  const mime = imageMime(name)
  if (mime !== null && bytes.length <= MAX_IMAGE_BYTES) {
    return { kind: 'image', mime, data: base64Of(bytes), name }
  }
  if (bytes.length > MAX_FILE_BYTES) {
    throw new Error(`it is over ${MAX_FILE_BYTES / 1024 / 1024} MB`)
  }
  const text = textOf(bytes)
  try {
    const path = await written(deps, name, text === null ? { data: base64Of(bytes) } : { text })
    return { kind: 'ref', ref: { kind: 'file', path, lines: null } }
  } catch (error) {
    if (text === null && codeOf(error) === INVALID_PARAMS)
      throw new Error(OLD_DAEMON, { cause: error })
    throw error
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined

/** A file that was not attached, and why, in words a person reads. */
export interface Missed {
  readonly name: string
  readonly why: string
}

/** The parts of `files` that could go, in order, and those that could not, each with why. */
export async function partsOf(
  deps: AttachDeps,
  files: readonly { readonly name: string; readonly bytes: Uint8Array }[],
): Promise<{ readonly parts: readonly DraftPart[]; readonly missed: readonly Missed[] }> {
  const outcomes = await Promise.all(
    files.map((file) =>
      partOf(deps, file.name, file.bytes).then(
        (part) => ({ part, missed: null }),
        (error: unknown) => ({ part: null, missed: { name: file.name, why: whyOf(error) } }),
      ),
    ),
  )
  const parts = outcomes.flatMap((outcome) => (outcome.part === null ? [] : [outcome.part]))
  const missed = outcomes.flatMap((outcome) => (outcome.missed === null ? [] : [outcome.missed]))
  return { parts, missed }
}

const whyOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** What a person is told of the files that did not go: their names, then why. */
export function missedText(missed: readonly Missed[]): string {
  const names = missed.map((file) => file.name)
  const list =
    names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  const verb = names.length < 2 ? "wasn't" : "weren't"
  return `${list} ${verb} attached: ${missed.map((file) => file.why).join('; ')}`
}

/**
 * The files the person picks with the system's chooser, read whole; empty when it is closed. It
 * opens from the tap that asked for it, as the WebView lets a chooser open only so.
 */
export function pickFiles(): Promise<
  readonly { readonly name: string; readonly bytes: Uint8Array }[]
> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? [])
      void Promise.all(
        files.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      ).then(resolve)
    })
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}
