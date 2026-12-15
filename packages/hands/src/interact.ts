/**
 * One `interact` in a page, in the order a person would act: an address, the controls (fields
 * filled, options picked, clicks), keys, a wait for text, then the page as an outline, with its
 * whole text when `read` asks. A control that is gone, covered or not found stops the call there:
 * its keys and wait were meant for that control (a fill that missed and an Enter would send the
 * form without the field), and so does an address that did not open: what follows was meant for
 * the page it would have shown. A ref (`e12`) names an element of the snapshot that showed it,
 * the one of the epoch `issued`: the probe refuses it once the page went on to another document
 * (whose refs start again from `e1`), and a ref no snapshot of the tab showed is refused here.
 * The page is a port, so this holds no platform.
 */
import type { Control, ControlAct } from './controls.ts'
import { controlRef, named, planActs, saidAct } from './controls.ts'
import type { Notice, PageText, PageView, ToolbarControl } from './reading.ts'
import { outlineText, readText, TOOLBAR, toldBlock } from './reading.ts'

/** The probe's snapshot of a page, as far as reading and acting need. */
export interface Snapshot extends PageView {
  readonly epoch: string
  readonly elements: readonly Control[]
}

/** What the probe does an act with: its op, the control's ref, the snapshot's epoch, the value. */
interface ProbeAct {
  readonly op: ControlAct['op']
  readonly ref: string
  readonly epoch: string
  readonly value?: string
}

/** A page as `interact` drives it; each throws an `Error` the agent reads. */
export interface PagePort {
  readonly goto: (url: string) => Promise<void>
  readonly snapshot: () => Promise<Snapshot>
  /** The act, the page's settling after it, and the load it started followed. */
  readonly act: (act: ProbeAct) => Promise<void>
  readonly toolbar: (control: ToolbarControl) => Promise<void>
  /** How many of `keys` were pressed. */
  readonly keys: (keys: readonly string[], delayMs: number) => Promise<number>
  readonly waitFor: (text: string, mostMs: number) => Promise<{ shown: boolean; ms: number }>
  readonly read: (offset: number, limit: number) => Promise<PageText>
  /** What the page told since it was last asked. */
  readonly told: () => readonly Notice[]
}

/** A call's answer before it is put into words. */
export interface Done {
  readonly report: string
  /** The page as it is now (an outline, or its changes); null when there is no page. */
  readonly state: string | null
  /** What it was to do or check did not hold: steps stop on it. */
  readonly missed: boolean
  /** A picture of the page, base64 with its type (`screenshot`). */
  readonly shot?: Picture
}

/** A call's answer, and the epoch of the snapshot it showed (null when it showed none): the
 *  snapshot the refs the agent reads next were issued by. */
export interface Interacted extends Done {
  readonly epoch: string | null
}

/** A picture as a tool's answer carries it: base64 with no `data:` prefix, and its type. */
export interface Picture {
  readonly data: string
  readonly mimeType: string
}

type Input = Readonly<Record<string, unknown>>

/** The fields an `interact` in a page takes besides `action` and `tab`. */
export const INTERACT_FIELDS = [
  'url',
  'click',
  'fill',
  'select',
  'keys',
  'key_delay_ms',
  'read',
  'offset',
  'wait_for',
  'yield_ms',
] as const

const DEFAULT_KEY_DELAY_MS = 60
const MAX_KEY_DELAY_MS = 2000
const DEFAULT_WAIT_MS = 10_000
const MAX_WAIT_MS = 15_000
const READ_LIMIT = 8000

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

const seconds = (ms: number): string => `${Math.floor(ms / 1000)}.${Math.floor((ms % 1000) / 100)}s`

/** A field this kind of tab does not take is refused with what it takes; nothing is done. */
export function unread(input: Input): void {
  const known: readonly string[] = ['action', 'tab', ...INTERACT_FIELDS]
  const stray = Object.keys(input).filter((field) => !known.includes(field))
  if (stray.length === 0) return
  const takes = INTERACT_FIELDS.map((field) => `\`${field}\``).join(', ')
  throw new Error(
    `a browser tab takes no ${stray.map((field) => `\`${field}\``).join(', ')}: nothing was done. It takes ${takes}.`,
  )
}

/** A ref the agent gave, with the epoch of the snapshot that showed it; or why it cannot act. */
function given(
  ref: string,
  issued: string | null,
): { ref: string; epoch: string } | { why: string } {
  if (issued !== null || TOOLBAR.some((control) => control === ref))
    return { ref, epoch: issued ?? '' }
  return { why: `no snapshot of this tab named ${ref}; read the page for its refs` }
}

/** The call's acts on controls, in order; false when one did not land (the rest not done). */
async function controls(
  page: PagePort,
  input: Input,
  issued: string | null,
  report: string[],
): Promise<boolean> {
  for (const act of planActs(input)) {
    const ref = controlRef(act.at)
    const found = ref !== null ? given(ref, issued) : await byName(page, act.at.trim())
    const notDone = (at: string, why: string) =>
      `${saidAct(act, at).replace(/\.$/, '')} not done: ${why}`
    if ('why' in found) {
      report.push(notDone(act.at.trim(), found.why))
      return false
    }
    try {
      const toolbar = TOOLBAR.find((control) => control === found.ref)
      if (toolbar !== undefined) await page.toolbar(toolbar)
      else {
        await page.act({
          op: act.op,
          ref: found.ref,
          epoch: found.epoch,
          ...(act.value === undefined ? {} : { value: act.value }),
        })
      }
    } catch (error) {
      report.push(notDone(found.ref, message(error)))
      return false
    }
    report.push(saidAct(act, found.ref))
  }
  return true
}

async function byName(page: PagePort, name: string) {
  const seen = await page.snapshot()
  const found = named(seen.elements, name)
  return 'ref' in found ? { ref: found.ref, epoch: seen.epoch } : found
}

/** A modifier a browser's own shortcuts are held with. */
const command = (part: string) => ['ctrl', 'control', 'meta', 'cmd', 'command'].includes(part)

/** A key that reloads the page as a browser's own shortcut does: Ctrl+R, Cmd+R, F5. */
function reloads(key: string): boolean {
  const parts = key.toLowerCase().split('+')
  const last = parts.pop() ?? ''
  if (!parts.every((part) => command(part) || part === 'shift')) return false
  return last === 'f5' || (last === 'r' && parts.some(command))
}

/** Keys pressed, the browser's own reload among them done by the browser. */
async function press(page: PagePort, keys: readonly string[], delay: number): Promise<void> {
  let run: string[] = []
  const flush = async () => {
    if (run.length === 0) return
    const pressed = await page.keys(run, delay)
    if (pressed < run.length) {
      throw new Error(
        `only the first ${pressed} of ${run.length} keys were pressed: a call presses that many at most`,
      )
    }
    run = []
  }
  for (const key of keys) {
    if (!reloads(key)) {
      run.push(key)
      continue
    }
    await flush()
    await page.toolbar('reload')
  }
  await flush()
}

/** The page as the agent reads it now, with its whole text when asked, and its snapshot's epoch. */
async function state(
  page: PagePort,
  input: Input,
): Promise<{ text: string; epoch: string | null }> {
  let seen: Snapshot
  try {
    seen = await page.snapshot()
  } catch (error) {
    return { text: `### Page\nThe page could not be read: ${message(error)}`, epoch: null }
  }
  const text = outlineText(seen)
  if (input['read'] !== true) return { text, epoch: seen.epoch }
  try {
    const whole = readText(await page.read(num(input['offset']) ?? 0, READ_LIMIT))
    return { text: text + whole, epoch: seen.epoch }
  } catch (error) {
    const why = `\n\n### Full text\nThe text could not be read: ${message(error)}`
    return { text: text + why, epoch: seen.epoch }
  }
}

/** The call's answer: its report with what the page told, and the page as it is now. */
async function answer(
  page: PagePort,
  input: Input,
  report: readonly string[],
  missed: boolean,
): Promise<Interacted> {
  const now = await state(page, input)
  return { report: withTold(page, report), state: now.text, missed, epoch: now.epoch }
}

/**
 * The call's fields carried out on `page`, in order, then the page as it is. `issued` is the epoch
 * of the snapshot the agent last read of this tab (null when it read none): its refs are that
 * snapshot's.
 */
export async function runInteract(
  page: PagePort,
  input: Input,
  url: string | null,
  issued: string | null,
): Promise<Interacted> {
  const report: string[] = []
  let missed = false
  if (url !== null) {
    try {
      await page.goto(url)
      report.push(`Opened ${url}.`)
    } catch (error) {
      report.push(`Opening ${url} did not finish (${message(error)}): nothing after it was done.`)
      return answer(page, {}, report, true)
    }
  }
  if (!(await controls(page, input, issued, report))) return answer(page, {}, report, true)
  const keys = Array.isArray(input['keys'])
    ? input['keys'].filter((key) => typeof key === 'string')
    : []
  if (keys.length > 0) {
    const delay = Math.min(num(input['key_delay_ms']) ?? DEFAULT_KEY_DELAY_MS, MAX_KEY_DELAY_MS)
    try {
      await press(page, keys, delay)
      report.push(`Pressed ${keys.length} keys.`)
    } catch (error) {
      missed = true
      report.push(`Pressing keys failed: ${message(error)}`)
    }
  }
  const wanted = typeof input['wait_for'] === 'string' ? input['wait_for'].trim() : ''
  if (wanted !== '') {
    const most = Math.min(num(input['yield_ms']) ?? DEFAULT_WAIT_MS, MAX_WAIT_MS)
    const said = await waitFor(page, wanted, most)
    missed ||= !said.shown
    report.push(said.text)
  }
  return answer(page, input, report, missed)
}

async function waitFor(page: PagePort, wanted: string, most: number) {
  try {
    const { shown, ms } = await page.waitFor(wanted, most)
    const text = shown
      ? `"${wanted}" appeared after ${seconds(ms)}`
      : `"${wanted}" did not appear within ${seconds(most)}: the page may still be working; wait again, or read what it shows`
    return { shown, text }
  } catch (error) {
    return { shown: false, text: `Waiting for "${wanted}" failed: ${message(error)}` }
  }
}

/** The report, and after it what the page told during the call. */
function withTold(page: PagePort, report: readonly string[]): string {
  const told = toldBlock(page.told())
  return [...report, ...(told === null ? [] : [told])].join('\n\n')
}
