/**
 * A project's Git reads through localixd, kept while the project is watched. The readers of a
 * project (the status bar, the tree's marks, the Git view) each ask a repository's status and the
 * project's repositories, and each asked again at every change: in a project of twenty
 * repositories one saved file was about fifty calls, and a build was a hundred frames a second.
 * Here one answer serves every reader that asks the same thing, an answer is kept until a change
 * touches it, and a change asks again only the repositories that hold what changed.
 *
 * What is trusted, and when. Only `git/status` and `git/repositories`, only while someone watches
 * the project (`watched`): with no watch nothing says an answer went stale, so every read asks.
 * A change localixd tells (`changed`) drops the answers of the repositories on the changed
 * folders' paths (above them and below); one under `.git`, or too much to say, drops all. A call
 * that is not a read (a stage, a commit, a write) drops all as it settles: the page changed
 * something itself. An answer under way when its repository changed is given to who asked and
 * not kept. Two guards for a watch that is not there: when localixd says it stopped watching the
 * project (`lost`) nothing is trusted until the project is reached again (`found`), and an answer
 * older than `MAX_AGE` is asked again at its next read, so a watch that failed in silence costs at
 * most that much staleness, at a reader's own ask. Nothing here waits or asks on a period.
 */
import type { FilesChangedNotification } from '@localix-ai/localixd-sdk'

import type { Request } from './daemon-files.ts'

/** The calls whose answers are kept. */
const KEPT = new Set(['_ai.localix/git/status', '_ai.localix/git/repositories'])
/** The calls that change nothing: every other one drops what is kept as it settles. */
const READS = new Set([
  ...KEPT,
  '_ai.localix/git/diff',
  '_ai.localix/git/branches',
  '_ai.localix/git/log',
  '_ai.localix/git/show',
  '_ai.localix/files/list',
  '_ai.localix/files/read',
  '_ai.localix/files/search',
  '_ai.localix/files/watch',
  '_ai.localix/files/unwatch',
])

/** How long an answer is trusted with no word of a change, in ms. */
const MAX_AGE = 10_000

/** One kept answer: the call under way, its answer once settled, and the changes it has seen. */
interface Slot {
  readonly root: string
  flight: Promise<unknown> | null
  answer: { readonly value: unknown; readonly at: number } | null
  /** Raised by every change that touches it: an answer asked under an older one is not kept. */
  turn: number
}

const rootOf = (params: unknown): string => {
  const root = (params as { readonly root?: unknown } | null)?.root
  return typeof root === 'string' ? root.replace(/\/+$/, '') : ''
}

/** Whether `a` holds `b` or `b` holds `a`: the folders on one path. */
const onOnePath = (a: string, b: string): boolean =>
  a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)

export function keptReads(
  request: Request,
  root: string,
  /** The moment now, in ms: the page's own clock, a test's hand. */
  now: () => number = () => performance.now(),
) {
  const base = root.replace(/\/+$/, '')
  const slots = new Map<string, Slot>()
  let watchers = 0
  /** localixd said it stopped watching the project: no change will be told until it is reached. */
  let deaf = false
  const trusted = (slot: Slot): slot is Slot & { answer: NonNullable<Slot['answer']> } =>
    watchers > 0 && !deaf && slot.answer !== null && now() - slot.answer.at < MAX_AGE
  const drop = (slot: Slot): void => {
    slot.answer = null
    slot.flight = null
    slot.turn += 1
  }
  const dropAll = (): void => {
    for (const [key, slot] of slots) {
      const idle = slot.flight === null
      drop(slot)
      if (idle) slots.delete(key)
    }
  }
  const read = (method: string, params: unknown): Promise<unknown> => {
    const key = `${method} ${JSON.stringify(params)}`
    const slot = slots.get(key) ?? { root: rootOf(params), flight: null, answer: null, turn: 0 }
    slots.set(key, slot)
    if (trusted(slot)) return Promise.resolve(slot.answer.value)
    if (slot.flight !== null) return slot.flight
    const turn = slot.turn
    const flight = (request as (method: string, params: unknown) => Promise<unknown>)(
      method,
      params,
    ).then(
      (value) => {
        if (slot.flight === flight) slot.flight = null
        if (slot.turn === turn && watchers > 0 && !deaf) slot.answer = { value, at: now() }
        return value
      },
      (error: unknown) => {
        if (slot.flight === flight) slot.flight = null
        throw error
      },
    )
    slot.flight = flight
    return flight
  }
  const through = (method: string, params: unknown): Promise<unknown> => {
    if (KEPT.has(method)) return read(method, params)
    const asked = (request as (method: string, params: unknown) => Promise<unknown>)(method, params)
    if (READS.has(method)) return asked
    // The page changes something: whatever was kept may no longer be so.
    return asked.finally(dropAll)
  }
  return {
    /** The daemon's `request`, its kept reads answered from what is kept. */
    request: through as Request,
    /** Whether someone watches the project now; with no one, nothing kept is trusted. */
    watched: (on: boolean): void => {
      const before = watchers
      watchers = Math.max(0, watchers + (on ? 1 : -1))
      // The first watcher and the last: what was read with no one watching, or is under way as
      // the watch begins or ends, had no one to say it changed.
      if (before === 0 || watchers === 0) dropAll()
    },
    /** localixd stopped watching the project: nothing is trusted until it is found again. */
    lost: (): void => {
      deaf = true
      dropAll()
    },
    /** The project is reached (and watched) again. */
    found: (): void => {
      deaf = false
      dropAll()
    },
    /** A change localixd told of the project: what it touched is asked again at its next read. */
    changed: (change: Pick<FilesChangedNotification, 'dirs' | 'git'>): void => {
      if (change.git || change.dirs === null || change.dirs === undefined) return dropAll()
      const touched = change.dirs.map((dir) => (dir === '' ? base : `${base}/${dir}`))
      for (const [key, slot] of slots) {
        if (key.startsWith('_ai.localix/git/repositories')) continue
        if (touched.some((dir) => onOnePath(dir, slot.root))) drop(slot)
      }
    },
  }
}
