/**
 * The daemon's log as its viewer reads it (`daemon-log.tsx`, TERM-137): a line's clock and words,
 * the lines a filter keeps (every word of the line, case aside), the day each run of lines is
 * from, so a log over midnight says where the day turns, and the text Copy puts on the clipboard.
 * Pure, so the viewer and its tests read the same rules.
 */
import type { LogLineView } from '@localix-code/contracts'

/** `10:42:07` from an ISO time; empty for none. */
export function clockOf(at: string | null): string {
  if (at === null) return ''
  const time = /T(\d{2}:\d{2}:\d{2})/.exec(at)
  return time?.[1] ?? ''
}

/** The fields as they read after the event: `key=value`, space apart. */
export function fieldsText(line: LogLineView): string {
  return Object.entries(line.fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ')
}

/** The whole line as one text: its clock, its level, its event and its fields. */
export function lineText(line: LogLineView): string {
  return [clockOf(line.at), line.level ?? '', line.event, fieldsText(line)]
    .filter((part) => part !== '')
    .join(' ')
}

/** The lines whose text holds `query`, case aside; all of them for an empty one. */
export function filtered(lines: readonly LogLineView[], query: string): readonly LogLineView[] {
  const asked = query.trim().toLowerCase()
  if (asked === '') return lines
  return lines.filter((line) => lineText(line).toLowerCase().includes(asked))
}

/** The day of an ISO time (`2026-12-15`); null for none. */
const dayOf = (at: string | null): string | null => (at === null ? null : at.slice(0, 10) || null)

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
export function logRows(lines: readonly LogLineView[]): readonly LogRow[] {
  const days = new Set(lines.map((line) => dayOf(line.at)).filter((day) => day !== null))
  const rows: LogRow[] = []
  let last: string | null = null
  lines.forEach((line, at) => {
    const day = dayOf(line.at)
    if (days.size > 1 && day !== null && day !== last) rows.push({ kind: 'day', day })
    if (day !== null) last = day
    rows.push({ kind: 'line', line, at })
  })
  return rows
}

/** What Copy puts on the clipboard: the lines shown, one a line. */
export const copied = (lines: readonly LogLineView[]): string => lines.map(lineText).join('\n')
