/**
 * The page's way to the plugin's other half, which stands at the file (`bridge.ts`): messages both
 * ways, and an ask with its one answer. Figma carries each under a name of its own, and writes from
 * whichever of the windows around this frame it likes, so none of them is asked for by name; what a
 * frame of the page's own sends (a file the chat shows) is never taken for Figma's.
 */
import type { AnswerOf, AnyAsk, AskKind, AskOf, ToPage, ToPlugin } from '../bridge.ts'

export interface PluginPort {
  readonly post: (message: ToPlugin) => void
  readonly ask: <K extends AskKind>(kind: K, ask: AskOf<K>) => Promise<AnswerOf<K>>
  /** Hears each message but the asks' answers; returns how to stop. */
  readonly hear: (listener: (message: Told) => void) => () => void
}

type Reply = Extract<ToPage, { readonly ask: number }>
export type Told = Exclude<ToPage, Reply>

/** The part of a window this takes: messages in, and the way out to the one around it. */
export interface Around {
  /** `own`: the message came from a frame this page holds. */
  readonly hear: (listener: (own: boolean, data: unknown) => void) => void
  readonly parent: { readonly postMessage: (message: unknown, to: string) => void }
}

/** How long an ask waits: a picture of a large frame takes Figma a while. */
const ANSWER_MS = 60_000

interface Waiting {
  readonly done: (answer: unknown) => void
  readonly failed: (why: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export function pluginPort(around: Around): PluginPort {
  const waiting = new Map<number, Waiting>()
  const listeners = new Set<(message: Told) => void>()
  let asked = 0
  const post = (message: ToPlugin): void =>
    around.parent.postMessage({ pluginMessage: message }, '*')
  const settle = (reply: Reply): void => {
    const one = waiting.get(reply.ask)
    if (one === undefined) return
    waiting.delete(reply.ask)
    clearTimeout(one.timer)
    if ('answer' in reply) one.done(reply.answer)
    else one.failed(new Error(reply.why))
  }
  around.hear((own, data) => {
    if (own || typeof data !== 'object' || data === null) return
    const message = (data as { readonly pluginMessage?: ToPage }).pluginMessage
    if (message === undefined) return
    if ('ask' in message) settle(message)
    else for (const listener of listeners) listener(message)
  })
  return {
    post,
    hear: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    ask: <K extends AskKind>(kind: K, ask: AskOf<K>) =>
      new Promise<AnswerOf<K>>((done, failed) => {
        const id = ++asked
        const timer = setTimeout(() => {
          waiting.delete(id)
          failed(new Error('Figma did not answer in time'))
        }, ANSWER_MS)
        waiting.set(id, { done: (answer) => done(answer as AnswerOf<K>), failed, timer })
        post({ type: 'ask', ask: id, what: { ...ask, kind } as unknown as AnyAsk })
      }),
  }
}

interface Framed<W> {
  readonly parent: W
}

/** Whether `from` is a frame inside `page`, at any depth. */
export function isInside<W extends Framed<W>>(page: W, from: W | null): boolean {
  for (let at = from; at !== null && at !== at.parent; at = at.parent)
    if (at.parent === page) return true
  return false
}

/** This page's own window. */
export const thisWindow = (): Around => ({
  hear: (listener) =>
    addEventListener('message', ({ source, data }: MessageEvent) =>
      listener(isInside(window, source as Window | null), data),
    ),
  parent,
})
