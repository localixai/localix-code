/**
 * Readable titles and one-line subjects for `window` MCP tool calls (`open`, `interact`,
 * `screenshot`, `steps`, `list`, `close`, `guide`) so remote viewers see what the agent is doing
 * in the browser, files, or terminals without opening raw JSON.
 */

type Input = Readonly<Record<string, unknown>>

const WINDOW_ACTIONS = [
  'open',
  'interact',
  'screenshot',
  'steps',
  'list',
  'close',
  'guide',
] as const
type WindowAction = (typeof WINDOW_ACTIONS)[number]

const str = (record: Input, key: string): string | null => {
  const value = record[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

const isRecord = (value: unknown): value is Input =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseInput(input: string | null): Input | null {
  if (!input) return null
  try {
    const parsed: unknown = JSON.parse(input)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function actionOf(record: Input): WindowAction | null {
  const raw = str(record, 'action')
  return WINDOW_ACTIONS.find((one) => one === raw) ?? null
}

function labelOf(value: unknown, prefix: string): string | null {
  if (typeof value === 'string' && value.trim() !== '') return `${prefix} ${value.trim()}`
  if (Array.isArray(value) && value.length > 0) return `${prefix} ${value.map(String).join(' ')}`
  return null
}

function fieldLabel(value: unknown, prefix: string): string | null {
  if (!isRecord(value)) return null
  const keys = Object.keys(value)
  if (keys.length === 0) return null
  return `${prefix} ${keys.length === 1 ? keys[0] : `${keys.length} fields`}`
}

function interactSubject(record: Input): string {
  const url = str(record, 'url')
  const waited = str(record, 'wait_for')
  const parts = [
    url ? `navigate ${url}` : null,
    fieldLabel(record['fill'], 'fill'),
    fieldLabel(record['select'], 'select'),
    labelOf(record['click'], 'click'),
    labelOf(record['keys'], 'keys'),
    waited ? `wait ${waited}` : null,
    str(record, 'input'),
    record['read'] === true ? 'read' : null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(', ') : (str(record, 'tab') ?? 'browser')
}

const SUBJECTS: { readonly [A in WindowAction]: (record: Input) => string } = {
  open: (record) =>
    str(record, 'url') ??
    str(record, 'path') ??
    str(record, 'command') ??
    str(record, 'browser') ??
    str(record, 'kind') ??
    'browser',
  interact: interactSubject,
  screenshot: (record) => {
    const tab = str(record, 'tab')
    const selector = str(record, 'selector')
    if (tab && selector) return `${tab} ${selector}`
    return selector ?? tab ?? 'browser'
  },
  steps: (record) => {
    const count = Array.isArray(record['steps']) ? record['steps'].length : 0
    return count > 0 ? `${count} ${count === 1 ? 'step' : 'steps'}` : 'browser'
  },
  list: () => 'tabs',
  close: (record) => {
    const tabs = record['tabs']
    if (Array.isArray(tabs) && tabs.length > 0) return tabs.map(String).join(', ')
    return str(record, 'tab') ?? 'tab'
  },
  guide: (record) => str(record, 'topic') ?? 'browser',
}

const TITLES: { readonly [A in WindowAction]: (record: Input) => string } = {
  open: (record) => {
    const kind = str(record, 'kind')
    if (kind === 'file' || str(record, 'path') !== null) return 'Open file'
    if (kind === 'terminal' || str(record, 'command') !== null) return 'Open terminal'
    return 'Open in browser'
  },
  interact: (record) => (str(record, 'input') !== null ? 'Type in terminal' : 'Browser interact'),
  screenshot: () => 'Screenshot',
  steps: () => 'Browser steps',
  list: () => 'List tabs',
  close: () => 'Close tab',
  guide: () => 'Browser guide',
}

/** Whether `title` is a raw or generic `window` MCP tool name that benefits from an action title. */
function isWindowToolTitle(title: string): boolean {
  const lower = title.toLowerCase()
  return (
    lower === '' ||
    lower === 'window' ||
    lower === 'browser' ||
    lower.endsWith('__window') ||
    lower.endsWith(':window') ||
    lower.endsWith('/window')
  )
}

/** One-line subject for a `window` tool call, or null if the input is not a window call. */
export function windowSubject(input: string | null): string | null {
  const record = parseInput(input)
  const action = record ? actionOf(record) : null
  return record && action ? SUBJECTS[action](record) : null
}

/** Friendly action title for a `window` tool call when its own title is generic; else null. */
export function windowTitle(title: string, input: string | null): string | null {
  if (!isWindowToolTitle(title.trim())) return null
  const record = parseInput(input)
  const action = record ? actionOf(record) : null
  return record && action ? TITLES[action](record) : null
}
