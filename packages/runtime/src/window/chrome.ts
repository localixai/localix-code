/**
 * The person's own Chrome in a chat's `window` tool (TERM-136, `browser: "chrome"`), beside the
 * window's own pages: one seam (`ChromeBrowser`, `chrome/chrome-browser.ts`) the tool forwards to.
 * `open` with `browser: "chrome"`, and every action on a Chrome tab's key (`c:w1`, the extension's
 * own `w1` under the window's prefix), goes to Chrome's own `window` tool for this chat, its keys
 * given to Chrome as Chrome names them and said back as the window does. The schema's `browser`
 * field and the words about Chrome are offered only while Chrome is (`chrome.offered()`); a call
 * for Chrome while it is not, or while Chrome is not reachable, is refused with the seam's reason,
 * and never done in another browser.
 */
import type { ChromeBrowser } from '../chrome/chrome-browser.ts'
import type { ToolOutput } from '../mcp/protocol.ts'
import type { WindowAct, WindowAnswer } from './tool.ts'

type Input = Readonly<Record<string, unknown>>

/** The prefix a Chrome tab's key has in the window. */
const PREFIX = 'c:'

/** The browsers an `open` names. */
const BROWSERS = ['internal', 'chrome'] as const

/** The field the schema has while Chrome is offered. */
export const CHROME_FIELDS: Readonly<Record<string, object>> = {
  browser: {
    type: 'string',
    enum: [...BROWSERS],
    description:
      "open: `internal`, a page tab of this window (the default), or `chrome`, the person's own Chrome, in a tab of yours (`c:w1`).",
  },
}

/** What the description says of Chrome while it is offered. */
export const CHROME_WORDS =
  'The person\'s own Chrome: `open` with `browser: "chrome"` opens an address there, in a tab of yours keyed `c:w1`; every action on a `c:` key acts in Chrome. Use it only for what needs their signed-in browser; a call that fails there is not tried in another browser.'

/** The actions that may reach Chrome. */
const ACTIONS = ['open', 'interact', 'screenshot', 'close', 'steps', 'guide'] as const

const isFields = (value: unknown): value is Input =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const chromeKey = (value: unknown): boolean => typeof value === 'string' && value.startsWith(PREFIX)

/** Whether `input` asks for Chrome: by `browser`, a `c:` tab, or a step that does. */
function forChrome(input: Input): boolean {
  if (input['browser'] === 'chrome' || chromeKey(input['tab'])) return true
  const tabs = input['tabs']
  if (Array.isArray(tabs) && tabs.some(chromeKey)) return true
  const steps = input['steps']
  return Array.isArray(steps) && steps.some((step) => isFields(step) && forChrome(step))
}

/** A key as Chrome names it. */
const unprefixed = (value: unknown): unknown =>
  chromeKey(value) ? (value as string).slice(PREFIX.length) : value

/** `input` as Chrome's tool takes it: its keys without the window's prefix, no `browser`. */
function toChrome(input: Input): Input {
  const out: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(input)) {
    if (field === 'browser') continue
    out[field] =
      field === 'tab'
        ? unprefixed(value)
        : field === 'tabs' && Array.isArray(value)
          ? value.map(unprefixed)
          : field === 'steps' && Array.isArray(value)
            ? value.map((step) => (isFields(step) ? toChrome(step) : step))
            : value
  }
  return out
}

/** Chrome's words with its tabs' keys as the window names them. */
const fromChrome = (text: string): string => text.replace(/\bw(\d+)\b/g, `${PREFIX}w$1`)

/** Chrome's tool output as the window's answer; its error the agent's error. */
function answerOf(out: ToolOutput): WindowAnswer {
  const text = fromChrome(out.text)
  if (out.isError) throw new Error(text)
  return out.images === undefined ? text : { text, images: out.images }
}

/** Chrome's listing of the chat's tabs, as lines under the window's own: none while it is not
 *  offered, its reason while it is not reachable. */
export async function chromeListing(chrome: ChromeBrowser, chat: string): Promise<string | null> {
  if (!chrome.offered()) return null
  try {
    const out = await chrome.call(chat, 'window', { action: 'list' })
    const lines = fromChrome(out.text)
      .split('\n')
      .filter((line) => !/^Version \d+\.$/.test(line) && line !== 'Open:' && line.trim() !== '')
    return `Chrome:\n${lines.length === 0 ? 'no tab of yours' : lines.join('\n')}`
  } catch (error) {
    return `Chrome: ${error instanceof Error ? error.message : String(error)}`
  }
}

/** `acts` with Chrome joined: what asks for Chrome goes there, the rest stays where it was. With
 *  `offered` the actions Chrome has that `acts` lacks are added (its steps, its guide); without,
 *  only the window's own are, still refusing a call for Chrome with the reason. */
export function withChrome(
  acts: Readonly<Record<string, WindowAct>>,
  chrome: ChromeBrowser | null,
  { chat, offered }: { readonly chat: string; readonly offered: boolean },
): Readonly<Record<string, WindowAct>> {
  if (chrome === null) return acts
  const joined: Record<string, WindowAct> = { ...acts }
  for (const action of ACTIONS) {
    const own = acts[action]
    if (own === undefined && !offered) continue
    joined[action] = async (input) => {
      const browser = input['browser']
      if (browser !== undefined && !BROWSERS.some((one) => one === browser))
        throw new Error(`\`browser\` is internal or chrome, not ${JSON.stringify(browser)}`)
      if (forChrome(input)) return answerOf(await chrome.call(chat, 'window', toChrome(input)))
      if (own === undefined) throw new Error(`\`${action}\` is not one of this window's actions`)
      return own(input)
    }
  }
  return joined
}
