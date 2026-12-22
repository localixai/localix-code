/**
 * What a person writes read into the form a field of the browser's own takes: a date (2026-11-05),
 * a time (14:30), both, a month, a week, a colour. Anything not understood is left as it is, and
 * the field then refuses it.
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: unknown): string => String(n).padStart(2, '0')

const monthIn = (t: string): number =>
  MONTHS.findIndex((name) => new RegExp(`\\b${name}`, 'i').test(t))

// 2026/11/05, 05.11.2026 (day first), 11/05/2026 (month first, unless the first number cannot be
// a month), "Nov 5, 2026", "5 November 2026".
export function isoDate(text: string): string {
  const t = text.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  let m = t.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  m = t.match(/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[3])]
    const [day, month] = m[2] === '.' || a > 12 ? [a, b] : [b, a]
    return `${m[4]}-${pad(month)}-${pad(day)}`
  }
  const month = monthIn(t)
  const day = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/)
  const year = t.match(/\b(\d{4})\b/)
  if (month >= 0 && day && year) return `${year[1]}-${pad(month + 1)}-${pad(day[1])}`
  return t
}

// "2:30 pm", "14.30", "9am", "14:30:15".
function isoTime(text: string): string {
  const m = text.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i)
  if (!m || (m[2] === undefined && m[4] === undefined)) return text.trim()
  const half = m[4]?.toLowerCase()
  const hour = (Number(m[1]) % (half ? 12 : 24)) + (half === 'p' ? 12 : 0)
  return `${pad(hour)}:${m[2] ?? '00'}${m[3] === undefined ? '' : `:${m[3]}`}`
}

// A day and a time in it: "2026-11-05 14:30", "Nov 5, 2026 2:30 pm".
function isoMoment(text: string): string {
  const t = text.trim().replace(/^(\d{4}-\d{2}-\d{2})T/, '$1 ')
  const m = t.match(/^(.*\S)[\s,]+(\d{1,2}(?:[:.]\d{2}){0,2}\s*(?:[ap]\.?m\.?)?)$/i)
  if (!m) return t
  return `${isoDate((m[1] ?? '').replace(/(?:,|\bat)$/i, ''))}T${isoTime(m[2] ?? '')}`
}

// "March 2027", "03/2027", "2027-3".
function isoMonth(text: string): string {
  const t = text.trim()
  const year = t.match(/\b(\d{4})\b/)?.[1]
  const named = monthIn(t)
  const number = t.replace(/\b\d{4}\b/, '').match(/\b(\d{1,2})\b/)?.[1]
  const month = named >= 0 ? named + 1 : number
  return year && month !== undefined ? `${year}-${pad(month)}` : t
}

// A colour by its name or in any of the ways a style sheet writes one, as #rrggbb.
function hexColour(text: string): string {
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return text.trim()
  context.fillStyle = '#000000'
  context.fillStyle = text.trim()
  return typeof context.fillStyle === 'string' ? context.fillStyle : text.trim()
}

/** The fields whose value is set whole, never typed: how what a person writes is read into each,
 *  and an example of what it takes. */
export const WHOLE: {
  readonly [type: string]:
    | { readonly read: (text: string) => string; readonly like: string }
    | undefined
} = {
  date: { read: isoDate, like: '2026-11-05' },
  time: { read: isoTime, like: '14:30' },
  'datetime-local': { read: isoMoment, like: '2026-11-05T14:30' },
  month: { read: isoMonth, like: '2026-11' },
  week: { read: (text) => text.trim(), like: '2026-W45' },
  color: { read: hexColour, like: '#3366ff' },
  range: { read: (text) => text.trim(), like: 'a number' },
}
