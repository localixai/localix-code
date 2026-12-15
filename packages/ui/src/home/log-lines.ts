/**
 * The daemon's log as its viewer reads it (`daemon-log.tsx`, TERM-137): a line's clock and words,
 * the lines a filter keeps (every word of the line, case aside), the day each run of lines is
 * from, so a log over midnight says where the day turns, and the text Copy puts on the clipboard.
 * The daemon writes its times in UTC; each is read in the person's own time zone (`zone`, the
 * system's unless a test fixes one), so a line's clock is the one on their wall and the day turns
 * at their midnight. Pure, so the viewer and its tests read the same rules.
 */
import type { LogLineView } from '@localix-code/contracts'

/** The system's time zone, where the person reads the log. */
const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

/** One reader of times per zone: a log of hundreds of lines is drawn again as each one comes. */
const READERS = new Map<string, Intl.DateTimeFormat>()

function readerOf(zone: string): Intl.DateTimeFormat {
  const known = READERS.get(zone)
  if (known !== undefined) return known
  const made = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  READERS.set(zone, made)
  return made
}

/** An ISO time's day (`2026-12-15`) and clock (`10:42:07`) in `zone`; null for none or a bad one. */
function placed(
  at: string | null,
  zone: string,
): { readonly day: string; readonly clock: string } | null {
  if (at === null) return null
  const time = new Date(at)
  if (Number.isNaN(time.getTime())) return null
  const parts = readerOf(zone).formatToParts(time)
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((each) => each.type === type)?.value ?? ''
  return {
    day: `${part('year')}-${part('month')}-${part('day')}`,
    clock: `${part('hour')}:${part('minute')}:${part('second')}`,
  }
}

/** `10:42:07` from an ISO time, in `zone`; empty for none. */
export function clockOf(at: string | null, zone: string = localZone()): string {
  return placed(at, zone)?.clock ?? ''
}

/** The fields as they read after the event: `key=value`, space apart. */
export function fieldsText(line: LogLineView): string {
  return Object.entries(line.fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ')
}

/** The whole line as one text: its clock, its level, its event and its fields. */
export function lineText(line: LogLineView, zone: string = localZone()): string {
  return [clockOf(line.at, zone), line.level ?? '', line.event, fieldsText(line)]
    .filter((part) => part !== '')
    .join(' ')
}

/** The lines whose text holds `query`, case aside; all of them for an empty one. */
export function filtered(
  lines: readonly LogLineView[],
  query: string,
  zone: string = localZone(),
): readonly LogLineView[] {
  const asked = query.trim().toLowerCase()
  if (asked === '') return lines
  return lines.filter((line) => lineText(line, zone).toLowerCase().includes(asked))
}

/** The day of an ISO time in `zone` (`2026-12-15`); null for none. */
const dayOf = (at: string | null, zone: string): string | null => placed(at, zone)?.day ?? null

/** `Dec 15` for a day, as a run of lines is headed. */
export function dayName(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return day
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** A row of the viewer: a line, or the day the lines after it are from. */
export type LogRow =
  | { readonly kind: 'day'; readonly day: string }
  | { readonly kind: 'line'; readonly line: LogLineView; readonly at: number }

/** The rows for `lines`: each line, a day's head before the first line of each day when the lines
 *  are from more than one. */
export function logRows(
  lines: readonly LogLineView[],
  zone: string = localZone(),
): readonly LogRow[] {
  const days = new Set(lines.map((line) => dayOf(line.at, zone)).filter((day) => day !== null))
  const rows: LogRow[] = []
  let last: string | null = null
  lines.forEach((line, at) => {
    const day = dayOf(line.at, zone)
    if (days.size > 1 && day !== null && day !== last) rows.push({ kind: 'day', day })
    if (day !== null) last = day
    rows.push({ kind: 'line', line, at })
  })
  return rows
}

/** What Copy puts on the clipboard: the lines shown, one a line. */
export const copied = (lines: readonly LogLineView[], zone: string = localZone()): string =>
  lines.map((line) => lineText(line, zone)).join('\n')
