/**
 * The `window` tool of a host whose terminals are localixd's (the Web, in a browser or as the
 * app), served to each chat's agent as its own: what it lists and opens are that chat's tabs, the
 * ones beside it in its work session, whether the person is looking at them or not. A terminal is
 * one of localixd's (`terminal-acts.ts`), opened in the chat's own folder. A file is shown in a tab
 * and read through localixd. The host gives the tabs (`WindowDocs`), the window's own pages where it
 * has a browser's hands for them (`WindowHands`, `hands.ts`), and whether its agents may reach the
 * window at all (Settings › Agents › Agent access): off, every call is refused, saying why, the
 * pages' actions too.
 */
import type { Request } from '../daemon-files.ts'
import { daemonFiles } from '../daemon-files.ts'
import type { Toolbox } from '../mcp/protocol.ts'
import { withWindow } from '../mcp/protocol.ts'
import type { ToolImage } from '../mcp/tool-info.ts'
import type { ChromeBrowser } from '../chrome/chrome-browser.ts'
import { givenFiles } from '../chrome/given-files.ts'
import { CHROME_FIELDS, CHROME_WORDS, chromeListing, withChrome } from './chrome.ts'
import type { WindowHands } from './hands.ts'
import { openKind, withHands } from './hands.ts'
import { lineOf, textOf, workdirOf } from './input.ts'
import { notHere, openDevice } from './device-acts.ts'
import { terminalShot, terminalsOf } from './terminal-acts.ts'
import type { WindowAct, WindowTab, WindowTool } from './tool.ts'
import { windowTool } from './tool.ts'

/** One chat's tabs, as the host keeps them, and how it shows a thing among them. */
export interface WindowDocs {
  /** The chat's tabs: its files and terminals, with the one in front of them shown. */
  readonly tabs: (chat: string) => readonly WindowTab[]
  /** The terminal a tab shows; null when the tab is not a terminal or not the chat's. */
  readonly terminalOf: (chat: string, key: string) => string | null
  /** The file a tab shows; null when it is not a file's. */
  readonly fileOf: (chat: string, key: string) => string | null
  /** The device a tab shows; null when it is not a device's. */
  readonly deviceOf: (chat: string, key: string) => string | null
  /** A tab of `path` among the chat's, brought in front of them, at `line` when one is asked; its key. */
  readonly openFile: (chat: string, path: string, line: number | null) => string
  /** A tab of terminal `id` among the chat's, brought in front of them; its key. */
  readonly openTerminal: (chat: string, id: string) => string
  /** A tab of device `id` among the chat's, or of the choice of one (null), brought in front of
   *  them; its key. */
  readonly openDevice: (chat: string, id: string | null) => string
  /** The tab let go of. */
  readonly close: (chat: string, key: string) => void
}

export interface DaemonWindowParts {
  readonly request: Request
  readonly docs: WindowDocs
  /** The folder chat `chat` works in, whichever project the window shows: its terminals open there
   *  when the agent names none, and its files are read there; null for a chat not known yet. */
  readonly folder: (chat: string) => string | null
  /** Whether the agents reach the window: Settings › Agents › Agent access. */
  readonly allowed: () => boolean
  /**
   * A picture of terminal `id` as the host draws it (JPEG), for a screenshot; null while it is
   * not drawn. Absent where the host draws none: a screenshot is then the screen's text alone.
   */
  readonly picture?: (id: string) => Promise<ToolImage | null>
  /** The window's own pages a chat's agent drives (the Mac's in-app browser): the hands of chat
   *  `chat`; absent where the window has no pages. */
  readonly hands?: (chat: string) => WindowHands
  /** The person's own Chrome (`browser: "chrome"`), where the host reaches it: in the schema only
   *  while it is offered; a call for it otherwise refused with why. */
  readonly chrome?: ChromeBrowser
}

const DESCRIPTION =
  'The Localix Code window the person watches, beside this chat: files shown in its tabs and real ' +
  'terminals on this machine (a dev server, a test run, a REPL), and the live screens of its ' +
  'simulators, emulators and virtual machines. Start with `{"action": "list"}`: ' +
  'what is open beside this chat; later give its version back as `since` to read only what ' +
  'changed. `open` a file by `path`, a terminal with its `command` (in `workdir`) or a ' +
  '`device` by its name (an iPhone, an Android phone: here, never in a window of its own), `interact` to ' +
  'type into a terminal (`input`, `wait_for`), `screenshot` to see a terminal (a picture and its text) or read a file, `close`.'

const REFUSED =
  'The person turned Agent access off (Settings › Agents): this chat cannot reach the window.'

const NO_INTERNAL_BROWSER =
  'The internal browser requires the Localix Code desktop app on the computer. Open Localix Code on the computer to use the internal browser, or enable Allow Agents to Use Chrome in Settings › Agents.'

const USE_CHROME_BROWSER =
  'The internal browser requires the Localix Code desktop app on the computer. Open Localix Code on the computer to use the internal browser, or pass `browser: "chrome"` to open a page in Chrome.'

/** The most of a file a screenshot gives, as the app reads one. */
const MOST_FILE = 2 * 1024 * 1024

type Input = Readonly<Record<string, unknown>>

/** A file shown among the chat's tabs, at the line the input asks if any; what the agent reads. */
function fileShown(docs: WindowDocs, chat: string, path: string, input: Input): string {
  const line = lineOf(input)
  const where = line === null ? '' : `, line ${line} in sight`
  return `${docs.openFile(chat, path, line)} (file): ${path}${where}`
}

/** The error thrown when `open` asks for a kind this host cannot open. */
function unsupportedOpen(parts: DaemonWindowParts, kind: string): never {
  if (kind === 'browser') {
    throw new Error(parts.chrome?.offered() === true ? USE_CHROME_BROWSER : NO_INTERNAL_BROWSER)
  }
  throw new Error(`\`kind\` is file, terminal or device here, not ${kind}`)
}

/** The chat's acts over localixd and the host's tabs. */
function actsOf(parts: DaemonWindowParts, chat: string): Readonly<Record<string, WindowAct>> {
  const { request, docs } = parts
  const files = daemonFiles(request, () => {
    const folder = parts.folder(chat)
    return folder === null ? [] : [folder]
  })
  const { start, prompted, screen, typeInto } = terminalsOf(request)
  const terminal = (key: string): string => {
    const id = docs.terminalOf(chat, key)
    if (id === null) throw new Error(`no terminal ${key} beside this chat: \`list\` says what is`)
    return id
  }
  const openTerminal = async (input: Input): Promise<string> => {
    const cwd = workdirOf(input, parts.folder(chat))
    if (cwd === null) {
      throw new Error(
        '`workdir` is needed, an absolute folder: the folder of this chat is not known',
      )
    }
    const id = await start(cwd)
    const key = docs.openTerminal(chat, id)
    const command = textOf(input, 'command')
    if (command === null) return `${key} (terminal): opened in ${cwd}`
    await prompted(id)
    return `${key} (terminal): ${await typeInto(id, `${command}\n`, input)}`
  }
  const openFile = async (input: Input): Promise<string> => {
    const path = textOf(input, 'path')
    if (path === null) throw new Error('`path` is needed to open a file')
    return fileShown(docs, chat, path, input)
  }

  const OPENS: Readonly<Record<string, (input: Input) => Promise<string>>> = {
    file: openFile,
    terminal: openTerminal,
    device: (input) => openDevice(request, (id) => docs.openDevice(chat, id), input),
  }
  /** A tab's key as the input names it; refused for a device's, which is touched another way. */
  const keyOf = (input: Input): string => {
    const key = textOf(input, 'tab') ?? ''
    const device = docs.deviceOf(chat, key)
    if (device !== null) throw notHere(device)
    return key
  }

  return {
    open: (input) => {
      const kind = openKind(input)
      const open = OPENS[kind]
      return open === undefined ? unsupportedOpen(parts, kind) : open(input)
    },
    interact: async (input) => {
      const key = keyOf(input)
      const file = docs.fileOf(chat, key)
      if (file !== null) return fileShown(docs, chat, file, input)
      const text = typeof input['input'] === 'string' ? input['input'] : null
      if (text === null) throw new Error('`input` is what to type into a terminal')
      return `${key}: ${await typeInto(terminal(key), text, input)}`
    },
    screenshot: async (input) => {
      const key = keyOf(input)
      const file = docs.fileOf(chat, key)
      if (file === null) return terminalShot(screen, parts.picture, terminal(key))
      const read = await files.read(file)
      if (read === null) return `${file} is binary, too large or gone: it is not read as text.`
      const text = read.slice(0, MOST_FILE)
      const whole = read.length <= MOST_FILE
      return `A file is read as text: it is below${whole ? '' : ' (its first 2 MB)'}.\n\n${text}`
    },
    close: async (input) => {
      const key = textOf(input, 'tab') ?? ''
      const id = docs.terminalOf(chat, key)
      if ([id, docs.fileOf(chat, key), docs.deviceOf(chat, key)].every((shown) => shown === null)) {
        throw new Error(`no tab ${key} beside this chat: \`list\` says what is open`)
      }
      docs.close(chat, key)
      if (id !== null) await request('_ai.localix/terminals/close', { terminalId: id })
      return `closed ${key}`
    },
  }
}

/** The tool of one chat, with Chrome offered or not. */
function toolOf(parts: DaemonWindowParts, chat: string, offered: boolean): WindowTool {
  const hands = parts.hands?.(chat) ?? null
  const chrome = parts.chrome ?? null
  const withIt = offered && chrome !== null
  const kinds = ['terminal', 'file', 'device', ...(hands?.kinds ?? [])]
  const fields = { ...hands?.fields, ...(withIt ? CHROME_FIELDS : {}) }
  const words = [DESCRIPTION, hands?.description, withIt ? CHROME_WORDS : undefined]
  return windowTool({
    kinds: withIt && !kinds.includes('browser') ? [...kinds, 'browser'] : kinds,
    description: words.filter((part) => part !== undefined).join('\n\n'),
    state: () => [],
    tabs: () => [...parts.docs.tabs(chat), ...(hands?.tabs() ?? [])],
    acts: withChrome(withHands(actsOf(parts, chat), hands), chrome, {
      chat,
      offered: withIt,
      files: (paths) => givenFiles(parts.request, paths),
    }),
    ...(Object.keys(fields).length === 0 ? {} : { fields }),
  })
}

/** The tool of one chat; `allowed` read at each call, so the switch takes effect at once, and
 *  Chrome's offer read at each listing and call, so its schema follows the setting. */
function chatWindow(parts: DaemonWindowParts, chat: string): WindowTool {
  const plain = toolOf(parts, chat, false)
  const chrome = parts.chrome ?? null
  const full = chrome === null ? plain : toolOf(parts, chat, true)
  const now = () => (chrome?.offered() === true ? full : plain)
  const call = async (input: Readonly<Record<string, unknown>>) => {
    const out = await now().call(input)
    if (input['action'] !== 'list' || out.isError || chrome === null) return out
    const listed = await chromeListing(chrome, chat)
    return listed === null ? out : { ...out, text: `${out.text}\n\n${listed}` }
  }
  return {
    get info() {
      return now().info
    },
    call: (input) =>
      parts.allowed() ? call(input) : Promise.resolve({ text: REFUSED, isError: true }),
  }
}

const NO_OTHERS: Toolbox = {
  instructions: 'The window the person watches beside this chat.',
  list: () => [],
  call: (name) => Promise.resolve({ text: `no tool ${name}`, isError: true }),
}

/** Maximum chat window toolboxes retained in the per-host LRU cache. */
const MAX_CHATS = 16

/**
 * Each chat's tools: its own window. With Agent access off a chat that asks what it has is given
 * nothing, and a call of one that had it is refused; on again, those that had it have it again.
 */
export function daemonWindow(parts: DaemonWindowParts): (chat: string) => Toolbox {
  // One tool per chat for the run, bounded by LRU: its listings' versions (`since`) are that chat's.
  const made = new Map<string, Toolbox>()
  return (chat) => {
    const known = made.get(chat)
    if (known !== undefined) {
      made.delete(chat)
      made.set(chat, known)
      return known
    }
    const tools = withWindow(chatWindow(parts, chat), NO_OTHERS)
    const own = { ...tools, list: () => (parts.allowed() ? tools.list() : []) }
    made.set(chat, own)
    while (made.size > MAX_CHATS) {
      const oldest = made.keys().next().value
      if (oldest === undefined) break
      made.delete(oldest)
    }
    return own
  }
}
