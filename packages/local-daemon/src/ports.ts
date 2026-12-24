/**
 * What the install and the updates need of the host they run in: its own surfaces for what they
 * say and ask (an editor's notifications, a notes app's notices), a place for one remembered
 * moment, and a way to download where the host's own `fetch` cannot (a page's is held to its
 * origin).
 */
import type { AttentionEvent, ProgressEvent, SettledEvent } from '@localix-code/core'

/** Moves a running piece of work: `share` 0 to 100 when it knows (else only the words change). */
export type Report = (share: number | null, detail?: string) => void

export interface DaemonCenter {
  /** Shows an event once; the `id` of the button pressed, or null. */
  readonly show: (event: SettledEvent | AttentionEvent) => Promise<string | null>
  /**
   * Runs `task` under a progress of the host's own; `signal` is aborted when the person stops it.
   * `quiet`: work that went by itself, shown where it does not interrupt.
   */
  readonly work: <T>(
    event: ProgressEvent,
    task: (report: Report, signal: AbortSignal) => Promise<T>,
    options: { readonly quiet: boolean },
  ) => Promise<T>
}

/** What is kept across the host's runs. */
export interface Memory {
  get(key: string): unknown
  update(key: string, value: unknown): PromiseLike<void>
}

/** A request that follows no redirect by itself. */
export type Net = (
  url: string,
  options: {
    readonly redirect: 'manual'
    readonly signal: AbortSignal
    readonly headers: Readonly<Record<string, string>>
  },
) => Promise<Response>

/** The process's own `fetch`, read at each call. */
export const processNet: Net = (url, options) => fetch(url, options)
