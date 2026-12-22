/**
 * One `interact` in a page, in the order a person would act: an address, a text found or the page
 * scrolled, the controls (fields filled, options picked, the pointer), text and keys typed where
 * the focus is, a wait for text, then the page as an outline, with its whole text when `read`
 * asks. A control that is gone, covered or not found stops the call there: its keys and wait were
 * meant for that control (a fill that missed and an Enter would send the form without the field),
 * and so does an address that did not open: what follows was meant for the page it would have
 * shown. A ref (`e12`) names an element of the snapshot that showed it: the probe refuses it once the page went on to another document (whose refs start again
 * from `e1`), and a ref no snapshot of the tab showed is refused here. The page is a port, so this
 * holds no platform.
 */
import type { ControlAct } from './controls.ts'
import { controlRef, isPoint, named, planActs, saidAct } from './controls.ts'
import { press } from './keyboard.ts'
import type { Known } from './known.ts'
import { inTheView } from './known.ts'
import type { Interacted, PagePort, ProbeAct, Snapshot } from './page.ts'
import { pick } from './pick.ts'
import { outlineText, readText, TOOLBAR, toldBlock } from './reading.ts'

type Input = Readonly<Record<string, unknown>>

/** The fields an `interact` in a page takes besides `action` and `tab`. */
export const INTERACT_FIELDS = [
  'url',
  'find',
  'scroll',
  'within',
  'fill',
  'select',
  'upload',
  'hover',
  'click',
  'double_click',
  'right_click',
  'drag',
  'dialog',
  'type',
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

/** Why something failed, in the error's own words. */
export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

const words = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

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

/** One call under way: its page, what it was asked, what its agent knows of the tab, what it did. */
interface Call {
  readonly page: PagePort
  readonly input: Input
  readonly known: Known
  readonly report: string[]
}

/** A control as an act finds it: its ref and epoch, or why there is none. */
type Found = { readonly ref: string; readonly epoch: string } | { readonly why: string }

/** The control `at` names for an act `op`: by its ref, by a point, or by its name in the page. */
async function find({ page, known }: Call, at: string, op: ControlAct['op']): Promise<Found> {
  const { issued, lies } = known
  const ref = controlRef(at)
  if (ref === null) {
    const seen = await page.snapshot({ named: at.trim() })
    const found = named(seen.elements, at.trim(), op)
    return 'ref' in found ? { ref: found.ref, epoch: seen.epoch } : found
  }
  if (isPoint(ref)) return { ref: inTheView(ref, lies), epoch: issued ?? '' }
  if (TOOLBAR.some((control) => control === ref)) return { ref, epoch: issued ?? '' }
  if (issued !== null) return { ref, epoch: issued }
  return { why: `no snapshot of this tab named ${ref}; read the page for its refs` }
}

/** One act carried out, and said; an error says why it was not. */
async function done(call: Call, act: ControlAct): Promise<string> {
  const { page } = call
  const from = await find(call, act.at, act.op)
  if ('why' in from) throw new Missed(act.at.trim(), from.why)
  const toolbar = TOOLBAR.find((control) => control === from.ref)
  if (toolbar !== undefined) {
    await page.toolbar(toolbar)
    return saidAct(act, from.ref)
  }
  let value = act.value
  if (act.to !== undefined) {
    const over = await find(call, act.to, act.op)
    if ('why' in over) throw new Missed(act.to.trim(), over.why)
    value = over.ref
  }
  const probe: ProbeAct = { op: act.op, ...from, ...(value === undefined ? {} : { value }) }
  try {
    const { drawn } = await page.act(probe)
    if (drawn !== undefined) await pick(page, probe, drawn)
  } catch (error) {
    throw new Missed(from.ref, message(error))
  }
  return saidAct(act, from.ref)
}

/** Why an act was not done, and the control it was for. */
class Missed extends Error {
  constructor(
    readonly at: string,
    why: string,
  ) {
    super(why)
  }
}

/** The call's acts on controls, in order; false when one did not land (the rest not done). */
async function controls(call: Call): Promise<boolean> {
  for (const act of planActs(call.input)) {
    try {
      call.report.push(await done(call, act))
    } catch (error) {
      const at = error instanceof Missed ? error.at : act.at.trim()
      call.report.push(`${saidAct(act, at).replace(/\.$/, '')} not done: ${message(error)}`)
      return false
    }
  }
  return true
}

/** Where a scroll goes, by the word an agent gives it. */
const WAYS = ['down', 'up', 'top', 'bottom'] as const

/** The page scrolled, or a control brought into view. */
async function scrolled(call: Call, to: string): Promise<string> {
  const way = WAYS.find((one) => one === to.toLowerCase())
  const pane = words(call.input['within'])
  const at = way === undefined ? to : pane
  const found = at === '' ? null : await find(call, at, 'hover')
  if (found !== null && 'why' in found) throw new Error(found.why)
  const stand = await call.page.scroll({ to: way ?? 'here', ...found })
  if (way === undefined) return `Scrolled to ${at}.`
  if (!stand.moved)
    return `Nothing moved: this is the ${way === 'up' || way === 'top' ? 'top' : 'end'}.`
  return `Scrolled ${way}: now at screen ${(stand.at + 1).toFixed(1)} of ${stand.of.toFixed(1)}.`
}

/** A text brought into sight, wherever in the page it is. */
async function sought(call: Call, text: string): Promise<{ said: string; missed: boolean }> {
  const pane = words(call.input['within'])
  const found = pane === '' ? null : await find(call, pane, 'hover')
  if (found !== null && 'why' in found) throw new Error(found.why)
  const { found: how, screens } = await call.page.seek({ text, ...found })
  const after = screens > 0 ? ` (${screens} screens on)` : ''
  const SAID = {
    here: `Found "${text}"${after}: it is in sight.`,
    folded: `"${text}" is in the page but folded away (a closed section, a menu not open): open that first.`,
    none: `"${text}" is nowhere in the page${screens > 0 ? ', looked through to its end' : ''}.`,
    late: `"${text}" did not show in ${screens} screens, and the time ran out: \`scroll\` on, or look \`within\` one list.`,
  }
  return { said: SAID[how], missed: how !== 'here' }
}

/** The page's whole text, a window of it, when the call asks. */
async function wholeText({ page, input }: Call): Promise<string | null> {
  if (input['read'] !== true) return null
  try {
    return readText(await page.read(num(input['offset']) ?? 0, READ_LIMIT))
  } catch (error) {
    return `### Full text\nThe text could not be read: ${message(error)}`
  }
}

/** The page as the agent reads it now, and its snapshot's epoch. */
async function state({ page, input }: Call): Promise<{ state: string; epoch: string | null }> {
  const within = words(input['within'])
  try {
    const seen: Snapshot = await page.snapshot(within === '' ? undefined : { within })
    return { state: outlineText(seen), epoch: seen.epoch }
  } catch (error) {
    return { state: `### Page\nThe page could not be read: ${message(error)}`, epoch: null }
  }
}

/** The call's answer: its report with what the page told, and the page as it is now. */
async function answer(call: Call, missed: boolean): Promise<Interacted> {
  const now = await state(call)
  const text = now.epoch === null ? null : await wholeText(call)
  const told = toldBlock(call.page.told())
  const report = [...call.report, ...(told === null ? [] : [told])].join('\n\n')
  return { ...now, report, text, missed }
}

/** The page moved to what the call is about: a text found, a scroll. True when it was missed. */
async function moved(call: Call): Promise<boolean> {
  const text = words(call.input['find'])
  const to = words(call.input['scroll'])
  try {
    if (text !== '') {
      const { said, missed } = await sought(call, text)
      call.report.push(said)
      if (missed) return true
    }
    if (to !== '') call.report.push(await scrolled(call, to))
    return false
  } catch (error) {
    call.report.push(`${text === '' ? 'Scrolling' : 'Finding it'} failed: ${message(error)}`)
    return true
  }
}

/** Text, then keys, typed where the focus is. True when they were missed. */
async function typed(call: Call): Promise<boolean> {
  const { page, input, report } = call
  const text = typeof input['type'] === 'string' ? input['type'] : ''
  const keys = Array.isArray(input['keys'])
    ? input['keys'].filter((key): key is string => typeof key === 'string')
    : []
  try {
    if (text !== '') {
      await page.type(text)
      report.push(`Typed ${Array.from(text).length} characters.`)
    }
    if (keys.length > 0) {
      const delay = Math.min(num(input['key_delay_ms']) ?? DEFAULT_KEY_DELAY_MS, MAX_KEY_DELAY_MS)
      await press(page, keys, delay)
      report.push(`Pressed ${keys.length} keys.`)
    }
    return false
  } catch (error) {
    report.push(`Typing failed: ${message(error)}`)
    return true
  }
}

/** What an answer to the page's own dialogs says: agree, refuse, or a prompt's text. */
function armed({ page, input }: Call): void {
  const said = words(input['dialog'])
  if (said === '') return page.dialog?.(null)
  if (page.dialog === undefined) throw new Error("this page's dialogs are the person's to answer")
  const refuse = /^(dismiss|cancel|no|false)$/i.test(said)
  const agree = /^(accept|ok|yes|true)$/i.test(said)
  page.dialog({ accept: !refuse, text: refuse || agree ? null : said })
}

/**
 * The call's fields carried out on `page`, in order, then the page as it is. `known` is what the
 * agent last read of this tab: the refs it gives are that snapshot's, the places that picture's.
 */
export async function runInteract(
  page: PagePort,
  input: Input,
  url: string | null,
  known: Known,
): Promise<Interacted> {
  const call: Call = { page, input, known, report: [] }
  const stopped = () => answer({ ...call, input: {} }, true)
  armed(call)
  if (url !== null) {
    try {
      await page.goto(url)
      call.report.push(`Opened ${url}.`)
    } catch (error) {
      call.report.push(
        `Opening ${url} did not finish (${message(error)}): nothing after it was done.`,
      )
      return stopped()
    }
  }
  if (await moved(call)) return stopped()
  if (!(await controls(call))) return stopped()
  let missed = await typed(call)
  const wanted = words(input['wait_for'])
  if (wanted !== '') {
    const most = Math.min(num(input['yield_ms']) ?? DEFAULT_WAIT_MS, MAX_WAIT_MS)
    const said = await waitFor(page, wanted, most)
    missed ||= !said.shown
    call.report.push(said.text)
  }
  return answer(call, missed)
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
