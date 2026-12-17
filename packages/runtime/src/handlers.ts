/**
 * The table that carries out each core effect with the host's ports. Each entry only hands the
 * effect to the port that owns it; asynchronous work reports its failure to the log, and a
 * `read` always answers with a `file` event, null when the file cannot be read, and a `write`
 * with a `written` event, not ok when it failed. What each port does is the host's: the editor's
 * diff and status bar in VS Code, the window's in the app. `diff` and `changes` are a host's to
 * leave out: one without them is not offered the controls that ask for them (`hostAbilities`).
 */
import type { HostMessage, SessionId, ViewId } from '@localix-code/contracts'
import type { Effect, HostEvent, LogLevel, Persisted, StatusView } from '@localix-code/core'

import type { Log } from './log.ts'
import type { EffectHandlers } from './registry.ts'

/** The files of a `changes` effect: each one's text before and after the turn. */
export type ChangedFile = Extract<Effect, { readonly kind: 'changes' }>['files'][number]

export interface EffectPorts {
  readonly feed: (event: HostEvent) => void
  readonly daemon: { start(): Promise<void>; stop(): Promise<void> }
  /** The connection to the daemon: what is sent to it and how its questions are answered. */
  readonly link: {
    call(effect: Extract<Effect, { kind: 'call' }>): void
    abandon(effect: Extract<Effect, { kind: 'abandon' }>): void
    tell(effect: Extract<Effect, { kind: 'tell' }>): void
    reply(effect: Extract<Effect, { kind: 'reply' }>): void
  }
  readonly post: (view: ViewId | null, message: HostMessage) => void
  /** A file's text, or null when it is gone or cannot be read: the core shows a change without it. */
  readonly read: (path: string) => Promise<string | null>
  readonly timer: (at: number | null) => void
  /** Shows one file's change; a host without a diff view leaves it out. */
  readonly diff?: (path: string, title: string, before: string, after: string) => Promise<void>
  /** Shows a turn's changes together; a host without a diff view leaves it out. */
  readonly changes?: (title: string, files: readonly ChangedFile[]) => Promise<void>
  /**
   * Makes a folder the workspace's one, on the same connection (a task opened); a host whose
   * folders are the editor's own leaves it out, and keeps them.
   */
  readonly folder?: (folder: string) => void
  /** Replaces a file's text while it reads `expected`; whether it did. */
  readonly write: (path: string, expected: string, text: string) => Promise<boolean>
  readonly notify: (
    level: 'info' | 'warning' | 'error',
    text: string,
    session: SessionId | null,
  ) => void
  readonly status: (status: StatusView) => void
  /** A new chat made with this client's own tools under `key` is `chat`; a host serving none leaves it out. */
  readonly served?: (key: string, chat: SessionId) => void
  readonly persist: (persisted: Persisted) => void
  readonly log: Log
  /** A request refused, its refusal shown to the person: its method and code alone, for the
   *  host's report of failures; a host that reports none leaves it out. */
  readonly refused?: (method: string, code: number) => void
}

/** A result the host cannot show: no control asked for it, so it is refused, never dropped. */
const unshown = (): Promise<never> => Promise.reject(new Error('this host has no diff view'))

export function effectHandlers(ports: EffectPorts): EffectHandlers {
  const failed = (what: string) => (error: unknown) =>
    ports.log.error(`${what}: ${error instanceof Error ? error.message : String(error)}`)
  const logAt: Readonly<Record<LogLevel, (text: string) => void>> = {
    debug: (text) => ports.log.debug(text),
    info: (text) => ports.log.info(text),
    warn: (text) => ports.log.warn(text),
    error: (text) => ports.log.error(text),
  }
  return {
    spawn: () => void ports.daemon.start().catch(failed('starting localixd')),
    kill: () => void ports.daemon.stop().catch(failed('stopping localixd')),
    call: (effect) => ports.link.call(effect),
    abandon: (effect) => ports.link.abandon(effect),
    tell: (effect) => ports.link.tell(effect),
    reply: (effect) => ports.link.reply(effect),
    post: (effect) => ports.post(effect.view, effect.message),
    timer: (effect) => ports.timer(effect.at),
    read: (effect) =>
      void ports
        .read(effect.path)
        .catch(() => null)
        .then((text) => ports.feed({ kind: 'file', request: effect.request, text })),
    diff: (effect) =>
      void (ports.diff ?? unshown)(effect.path, effect.title, effect.before, effect.after).catch(
        failed('opening the diff'),
      ),
    changes: (effect) =>
      void (ports.changes ?? unshown)(effect.title, effect.files).catch(
        failed('opening the changes'),
      ),
    write: (effect) =>
      void ports
        .write(effect.path, effect.expected, effect.text)
        .catch((error: unknown) => {
          failed(`writing ${effect.path}`)(error)
          return false
        })
        .then((ok) => ports.feed({ kind: 'written', request: effect.request, ok })),
    folder: (effect) =>
      ports.folder === undefined
        ? ports.log.debug(`this host keeps its own folders, not ${effect.folder}`)
        : ports.folder(effect.folder),
    notify: (effect) => ports.notify(effect.level, effect.text, effect.session),
    status: (effect) => ports.status(effect.status),
    served: (effect) => ports.served?.(effect.key, effect.chat),
    persist: (effect) => ports.persist(effect.persisted),
    log: (effect) => logAt[effect.level](effect.text),
    refused: (effect) => ports.refused?.(effect.method, effect.code),
  }
}
