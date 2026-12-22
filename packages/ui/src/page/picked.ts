/**
 * Which chat a file on its way was picked in: it goes there, whichever chat is on the screen by
 * the time it has arrived.
 */
import type { Signal } from '../host.tsx'

type Files = Extract<Signal, { type: 'attaching' }>

export interface Picked {
  /** The files each told its chat: a new one is of `now`, the chat on the screen. */
  readonly place: (told: Files, now: string) => Files
  /** The chat file `id` was picked in; none for parts that are no picked file. */
  readonly chatOf: (id: string | undefined) => string | undefined
}

export function createPicked(): Picked {
  const chats = new Map<string, string>()
  return {
    place: (told, now) => ({
      ...told,
      files: told.files.map((file) => {
        const into = chats.get(file.id) ?? now
        chats.set(file.id, into)
        return { ...file, into }
      }),
    }),
    chatOf: (id) => (id === undefined ? undefined : chats.get(id)),
  }
}
