/**
 * The relay's timings (TERM-118 E6.5, `bun run bench:relay`): the moments are taken inside the
 * pages (`apps/web/tests/support/waiters.ts`), so no test's polling is in them; here they are
 * gathered into a series, summed up (p50, p95, p99, the greatest, failures) against the budget,
 * and written as JSON. A network profile adds its round trip to the page's sockets to the relay,
 * half each way, in order.
 */
import type { Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** A network between the pages and the relay: the round trip it adds, in ms. */
export interface Profile {
  readonly name: string
  readonly rtt: number
}

export const PROFILES: readonly Profile[] = [
  { name: 'local', rtt: 0 },
  { name: 'rtt50', rtt: 50 },
]

/** One measure's series: its budget for p95, and each try's ms or why it failed. */
export interface Series {
  readonly name: string
  readonly budget: number
  readonly times: number[]
  readonly failures: string[]
}

export const series = (name: string, budget: number): Series => ({
  name,
  budget,
  times: [],
  failures: [],
})

/** The `p`th percentile of sorted `times`, by nearest rank. */
const rank = (sorted: readonly number[], p: number): number =>
  sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN

const round = (ms: number): number => Math.round(ms * 10) / 10

export function summary(of: Series) {
  const sorted = of.times.toSorted((a, b) => a - b)
  const p95 = rank(sorted, 95)
  return {
    name: of.name,
    count: sorted.length,
    failures: of.failures.length,
    p50: round(rank(sorted, 50)),
    p95: round(p95),
    p99: round(rank(sorted, 99)),
    max: round(sorted.at(-1) ?? Number.NaN),
    budgetP95: of.budget,
    withinBudget: of.failures.length === 0 && p95 <= of.budget,
    firstFailures: of.failures.slice(0, 3),
  }
}

/** One try into `into`: its ms, or its failure kept with the try's number. */
export async function sample(into: Series, attempt: number, run: () => Promise<number>) {
  try {
    into.times.push(await run())
  } catch (error) {
    into.failures.push(`${attempt}: ${String(error).slice(0, 300)}`)
  }
}

/**
 * The page's sockets to the relay through Playwright, `profile`'s round trip added half each
 * way, every frame in order (one delay for all keeps them so). While `away` says so a socket is
 * refused, as with no network; `cut` closes the open ones on both sides.
 */
export async function throughNetwork(page: Page, profile: Profile) {
  const half = profile.rtt / 2
  const later = (send: () => void) => (half === 0 ? send() : void setTimeout(send, half))
  const open: { close: () => Promise<void> }[] = []
  const state = { away: false }
  await page.routeWebSocket(/\/v1\/connect\//, async (socket) => {
    if (state.away) return socket.close({ code: 1012, reason: 'no network' })
    const server = socket.connectToServer()
    socket.onMessage((message) => later(() => server.send(message)))
    server.onMessage((message) => later(() => socket.send(message)))
    open.push({
      close: async () => {
        await server.close({ code: 1012, reason: 'away' })
        await socket.close({ code: 1012, reason: 'away' })
      },
    })
  })
  return {
    state,
    cut: async () => {
      for (const each of open.splice(0)) await each.close()
    },
  }
}

/** Where the timings go: `BENCH_OUT`, or apps/web's `test-results/bench`. */
export function written(name: string, report: unknown): string {
  const folder =
    process.env['BENCH_OUT'] ?? resolve(import.meta.dirname, '../../test-results/bench')
  mkdirSync(folder, { recursive: true })
  const path = resolve(folder, `${name}.json`)
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`)
  return path
}
