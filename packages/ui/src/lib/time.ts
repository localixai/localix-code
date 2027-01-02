/**
 * Time as the chat says it: which day group a session falls in (Today, Yesterday, Previous 7
 * Days, Earlier), the
 * short label beside a row, and a duration ("12s", "1m 05s"). Pure: `now` is always passed in, so
 * the same call gives the same words in a test and on screen.
 */

const DAY_GROUPS = ['today', 'yesterday', 'week', 'earlier'] as const
export type DayGroup = (typeof DAY_GROUPS)[number]

const DAY_GROUP_LABELS: { readonly [G in DayGroup]: string } = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'Previous 7 Days',
  earlier: 'Earlier',
}

const DAY = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Local midnight of the day `at` falls on. */
function startOfDay(at: number): number {
  const date = new Date(at)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Whole local days between the day of `at` and the day of `now` (0: the same day). */
function daysAgo(at: number, now: number): number {
  return Math.round((startOfDay(now) - startOfDay(at)) / DAY)
}

export function dayGroup(at: number, now: number): DayGroup {
  const days = daysAgo(at, now)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return days <= 7 ? 'week' : 'earlier'
}

export interface DayBucket<T> {
  readonly label: string
  readonly rows: readonly T[]
}

/**
 * Rows in day groups, in the order given (the list is newest first). A group with no row is left
 * out; rows of one group stay together even if the input interleaves them.
 */
export function groupByDay<T>(
  rows: readonly T[],
  at: (row: T) => number,
  now: number,
): DayBucket<T>[] {
  const buckets = new Map<DayGroup, T[]>()
  for (const row of rows) {
    const group = dayGroup(at(row), now)
    const bucket = buckets.get(group)
    if (bucket) bucket.push(row)
    else buckets.set(group, [row])
  }
  return DAY_GROUPS.flatMap((group) => {
    const bucket = buckets.get(group)
    return bucket ? [{ label: DAY_GROUP_LABELS[group], rows: bucket }] : []
  })
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** The clock time, `14:05`. */
export function clock(at: number): string {
  const date = new Date(at)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * The short label of a moment: the time today, "Yesterday", the weekday within a week, the date
 * this year, the date with the year before that.
 */
export function timeLabel(at: number, now: number): string {
  const days = daysAgo(at, now)
  const date = new Date(at)
  if (days <= 0) return clock(at)
  if (days === 1) return 'Yesterday'
  if (days < 7) return WEEKDAYS[date.getDay()] ?? ''
  const day = `${MONTHS[date.getMonth()] ?? ''} ${date.getDate()}`
  return date.getFullYear() === new Date(now).getFullYear() ? day : `${day}, ${date.getFullYear()}`
}

/** A span of time in the fewest words: `0s`, `12s`, `1m 05s`, `2h 03m`. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${pad(seconds % 60)}s`
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`
}

/** A tool's measured time, shown only when it is long enough to matter: `1.4s`, `2m 10s`. */
export function toolTime(ms: number): string | null {
  if (ms < 1000) return null
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : duration(ms)
}

/** How long it has gone on, in one short word: the minutes, a begun one as one, then the hours, then the days. */
export function shortSpan(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}
