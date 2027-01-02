/**
 * Readable titles and one-line subjects for `window` MCP tool calls (`open`, `interact`,
 * `screenshot`, `steps`, `list`, `close`, `guide`) so remote viewers see what the agent is doing
 * in the browser, files, or terminals without opening raw JSON. Its `app` tool's are in
 * `app-face.ts`.
 */
import { appSubject, appTitle, isAppTool, programOf } from './app-face.ts'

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

interface Opening {
  readonly title: string
  readonly subject: (record: Input) => string
}

/** What an open of a kind is called and what it is about; any other kind is a page's. */
const OPENS: ReadonlyMap<string, Opening> = new Map([
  [
    'terminal',
    {
      title: 'Open terminal',
      subject: (record) => str(record, 'command') ?? 'terminal',
    },
  ],
  ['file', { title: 'Open file', subject: (record) => str(record, 'path') ?? 'file' }],
])
const OPENS_PAGE: Opening = {
  title: 'Open in browser',
  subject: (record) =>
    str(record, 'url') ?? str(record, 'browser') ?? str(record, 'kind') ?? 'browser',
}

/** What an open does, by the tool's own rule (`openKind` of the runtime's `window/hands.ts`): the
 *  kind it names, else a browser for an address, a file for a path, else a terminal. The words
 *  never follow a field the call leaves aside. */
function openOf(record: Input): Opening {
  const given =
    str(record, 'url') !== null ? 'browser' : str(record, 'path') !== null ? 'file' : 'terminal'
  return OPENS.get(str(record, 'kind') ?? given) ?? OPENS_PAGE
}

const SUBJECTS: { readonly [A in WindowAction]: (record: Input) => string } = {
  open: (record) => openOf(record).subject(record),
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
  open: (record) => openOf(record).title,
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

/** The input of a call titled `title` as the `window` tool's, with its action; null for another
 *  tool's, whose own `action` means something else. */
function windowCall(title: string, input: string | null) {
  if (!isWindowToolTitle(title.trim())) return null
  const record = parseInput(input)
  const action = record ? actionOf(record) : null
  return record && action ? { record, action } : null
}

/** The input of a call of the `app` tool; null for another tool's. */
const appCall = (title: string, input: string | null): Input | null =>
  isAppTool(title.trim()) ? (parseInput(input) ?? {}) : null

/** The program a call of the `app` tool runs, to be read as code; null for one that runs none, and for another tool's. */
export function appProgram(title: string, input: string | null): string | null {
  const app = appCall(title, input)
  return app === null ? null : programOf(app)
}

/** One-line subject for a `window` tool call, or null if the call is not one. */
export function windowSubject(title: string, input: string | null): string | null {
  const app = appCall(title, input)
  if (app !== null) return appSubject(app)
  const call = windowCall(title, input)
  return call ? SUBJECTS[call.action](call.record) : null
}

/** The one-line subject where it only sums the call's fields up (`fill e2, click e3`, `3 steps`):
 *  an open's is a field itself. Null for an open, and for another tool's call. */
export function windowSummary(title: string, input: string | null): string | null {
  const call = windowCall(title, input)
  return call && call.action !== 'open' ? SUBJECTS[call.action](call.record) : null
}

/** Friendly action title for a `window` tool call when its own title is generic; else null. */
export function windowTitle(title: string, input: string | null): string | null {
  const app = appCall(title, input)
  if (app !== null) return appTitle(app)
  const call = windowCall(title, input)
  return call ? TITLES[call.action](call.record) : null
}
