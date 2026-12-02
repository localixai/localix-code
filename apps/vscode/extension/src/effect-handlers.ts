/**
 * The table that carries out each core effect with the host's adapters. Each entry only hands
 * the effect to the adapter that owns it; asynchronous work reports its failure to the log, and
 * a `read` always answers with a `file` event, null when the file cannot be read, and a `write`
 * with a `written` event, not ok when it failed.
 */
import { readFile } from 'node:fs/promises'

import type { HostMessage, SessionId, ViewId } from '@localix-code/contracts'
import type { Effect, HostEvent, LogLevel, Persisted, StatusView } from '@localix-code/core'

import type { Log } from './daemon/daemon-process.ts'
import type { ChangedFile } from './diff/diff-view.ts'
import type { EffectHandlers } from './effect-registry.ts'

export interface EffectPorts {
  readonly feed: (event: HostEvent) => void
  readonly daemon: { start(): Promise<void>; stop(): Promise<void> }
  /** The connection to the daemon: what is sent to it and how its questions are answered. */
  readonly link: {
    call(effect: Extract<Effect, { kind: 'call' }>): void
    tell(effect: Extract<Effect, { kind: 'tell' }>): void
    reply(effect: Extract<Effect, { kind: 'reply' }>): void
    refuse(effect: Extract<Effect, { kind: 'refuse' }>): void
  }
  readonly post: (view: ViewId | null, message: HostMessage) => void
  readonly timer: (at: number | null) => void
  readonly diff: (path: string, title: string, before: string, after: string) => Promise<void>
  readonly changes: (title: string, files: readonly ChangedFile[]) => Promise<void>
  /** Replaces a file's text while it reads `expected`; whether it did. */
  readonly write: (path: string, expected: string, text: string) => Promise<boolean>
  readonly notify: (
    level: 'info' | 'warning' | 'error',
    text: string,
    session: SessionId | null,
  ) => void
  readonly status: (status: StatusView) => void
  readonly persist: (persisted: Persisted) => void
  readonly log: Log
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    // A file that is gone or unreadable is the core's `null`: it shows the change without it.
    return null
  }
}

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
    tell: (effect) => ports.link.tell(effect),
    reply: (effect) => ports.link.reply(effect),
    refuse: (effect) => ports.link.refuse(effect),
    post: (effect) => ports.post(effect.view, effect.message),
    timer: (effect) => ports.timer(effect.at),
    read: (effect) =>
      void readText(effect.path).then((text) =>
        ports.feed({ kind: 'file', request: effect.request, text }),
      ),
    diff: (effect) =>
      void ports
        .diff(effect.path, effect.title, effect.before, effect.after)
        .catch(failed('opening the diff')),
    changes: (effect) =>
      void ports.changes(effect.title, effect.files).catch(failed('opening the changes')),
    write: (effect) =>
      void ports
        .write(effect.path, effect.expected, effect.text)
        .catch((error: unknown) => {
          failed(`writing ${effect.path}`)(error)
          return false
        })
        .then((ok) => ports.feed({ kind: 'written', request: effect.request, ok })),
    notify: (effect) => ports.notify(effect.level, effect.text, effect.session),
    status: (effect) => ports.status(effect.status),
    persist: (effect) => ports.persist(effect.persisted),
    log: (effect) => logAt[effect.level](effect.text),
  }
}
