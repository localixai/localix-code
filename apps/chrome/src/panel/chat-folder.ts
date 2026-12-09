/**
 * A folder of its own for each new chat of the panel. localixd lets the browser reach only its
 * chats' folder (`hello.chats`, `~/.localix/chrome`): what a page shows the agent is written by
 * whoever made the page, so the agent never gets the person's home. A new chat is made a folder
 * there (`_ai.localix/files/mkdir`), named by the moment and a random tail, and starts in it.
 * A chat started from another's model keeps that chat's folder, as the core does.
 */
import type { Request } from '@localix-code/runtime'
import type { Intent } from '@localix-code/contracts'

export interface OwnFolders {
  /** The chats' folder localixd named, by its real path. */
  readonly chats: string
  /** The intent, as the client takes it. */
  readonly act: (intent: Intent) => void
  readonly request: Request
  /** A new folder's name. */
  readonly name: () => string
  readonly log: (text: string) => void
}

const two = (value: number): string => String(value).padStart(2, '0')

/** `2026-12-07-090503-a1b2`: the local moment, then `tail()`, so names sort as chats began. */
export function chatFolderName(at: Date, tail: () => string): string {
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`
  return `${day}-${time}-${tail()}`
}

/** Four hex digits from the system's random source. */
export function randomTail(): string {
  const [value = 0] = crypto.getRandomValues(new Uint16Array(1))
  return value.toString(16).padStart(4, '0')
}

type NewChat = Extract<Intent, { readonly type: 'session.new' }>

/**
 * The intents that start a chat, read for whether it has no folder of its own: none named, or
 * the chats' folder itself, as the home screen names it. A chat from another's model keeps that
 * chat's folder.
 */
const STARTS: {
  readonly [K in Intent['type']]?: (intent: NewChat, chats: string) => boolean
} = {
  'session.new': (intent, chats) =>
    intent.model === null && (intent.cwd === null || intent.cwd === chats),
}

/** `intent` when it starts a chat with no folder of its own: one is made for it. */
const startsPlain = (intent: Intent, chats: string): NewChat | null =>
  STARTS[intent.type]?.(intent as NewChat, chats) ? (intent as NewChat) : null

/** `act`, with each new chat made a folder of its own first. */
export function withOwnFolders(deps: OwnFolders): (intent: Intent) => void {
  const { chats, act, request, log } = deps
  return (intent) => {
    const start = startsPlain(intent, chats)
    if (start === null) return act(intent)
    const name = deps.name()
    request('_ai.localix/files/mkdir', { root: chats, path: name }).then(
      () => act({ ...start, cwd: `${chats}/${name}` }),
      (error: unknown) => {
        log(`the new chat's folder was not made, so it starts in ${chats}: ${String(error)}`)
        act({ ...start, cwd: chats })
      },
    )
  }
}
