/**
 * What a held page does besides what its outline shows, told by the debugger's events: the
 * requests it is waiting for, its own dialogs, the windows it opens, the files it sends down, and,
 * on this computer's own addresses, what a developer reads in the console. It keeps what
 * happened; `held-tabs.ts` hands it the events and does what it says.
 */
import type { DialogAnswer, Notice } from '@localix-code/hands'

/** A request still out: what for, since when, and whether the page's own site was asked. */
export interface Request {
  readonly method: string
  readonly path: string
  readonly at: number
  readonly own: boolean
}

/** A dialog of the page's that is up now. */
export interface Dialog {
  readonly kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload'
  readonly text: string
  /** What a prompt offers as its answer. */
  readonly offers: string
}

/** The kinds of request whose answer a page draws; a picture, a font or a beacon is none. */
const DRAWN = new Set(['XHR', 'Fetch', 'Script', 'Document'])

/** How long a request that an act started is waited for: one to the page's own site, and one to
 *  another's (an analytics call, or a search service's answer). */
const OWN_MS = 4000
const OTHER_MS = 1200

/** The most of a kind told in one answer: a page that fails in a loop says so once or twice. */
const MOST = 5

type Loose = Readonly<Record<string, unknown>>
const isLoose = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The site of an address, by the last two labels of its host: enough to tell a page's own from
 *  another's. */
const siteOf = (url: string): string => {
  if (!URL.canParse(url)) return ''
  const { hostname } = new URL(url)
  return /^[\d.]+$/.test(hostname) ? hostname : hostname.split('.').slice(-2).join('.')
}

const pathOf = (url: string): string => {
  if (!URL.canParse(url)) return url.slice(0, 80)
  const at = new URL(url)
  return `${at.pathname}${at.search === '' ? '' : '?…'}`.slice(0, 80)
}

/** What the console was handed, in words: a text, a number, or how a thing describes itself. */
const spoken = ({ value, description }: Loose): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : text(description)

const clipped = (value: string, most: number): string =>
  value.length > most ? `${value.slice(0, most)}…` : value

/** Whether `url` is an address of this computer, where a developer's own page runs. */
export function isLocal(url: string): boolean {
  if (!URL.canParse(url)) return false
  const { hostname } = new URL(url)
  return /^(localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0)$|\.(localhost|local|test)$/.test(hostname)
}

export class PageWatch {
  private readonly out = new Map<string, Request>()
  private readonly asked = new Map<string, Request>()
  private notices: Notice[] = []
  private waiting = new Set<() => void>()
  /** Addresses the page opened windows at, not yet claimed. */
  private windows: { readonly url: string; readonly at: number }[] = []
  dialog: Dialog | null = null
  /** The page's address, which says whose requests are its own. */
  url = ''

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** One event of the debugger's. */
  heard(method: string, params: unknown): void {
    if (isLoose(params)) this.HEARD[method]?.(params)
  }

  private readonly HEARD: Readonly<Record<string, (params: Loose) => void>> = {
    'Network.requestWillBeSent': (params) => this.sent(params),
    'Network.responseReceived': (params) => this.answered(params),
    'Network.loadingFinished': (params) => this.done(text(params['requestId'])),
    'Network.loadingFailed': (params) => this.failed(params),
    'Page.javascriptDialogOpening': (params) => {
      const kind = (['alert', 'confirm', 'prompt', 'beforeunload'] as const).find(
        (one) => one === params['type'],
      )
      this.dialog = {
        kind: kind ?? 'alert',
        text: text(params['message']),
        offers: text(params['defaultPrompt']),
      }
    },
    'Page.javascriptDialogClosed': () => {
      this.dialog = null
    },
    'Page.windowOpen': (params) => {
      this.windows.push({ url: text(params['url']), at: this.now() })
    },
    'Page.downloadWillBegin': (params) =>
      this.tell('download', `a download began: ${clipped(text(params['suggestedFilename']), 120)}`),
    'Page.frameNavigated': (params) => this.went(params),
    'Runtime.exceptionThrown': (params) => this.threw(params),
    'Runtime.consoleAPICalled': (params) => this.logged(params),
  }

  private sent(params: Loose): void {
    const { request, type } = params
    if (!isLoose(request) || !DRAWN.has(text(type))) return
    const url = text(request['url'])
    const one: Request = {
      method: text(request['method']),
      path: pathOf(url),
      at: this.now(),
      own: siteOf(url) === siteOf(this.url),
    }
    this.out.set(text(params['requestId']), one)
    this.asked.set(text(params['requestId']), one)
    if (this.asked.size > 500) this.asked.delete(this.asked.keys().next().value ?? '')
  }

  private done(id: string): void {
    if (this.out.delete(id)) for (const look of this.waiting) look()
  }

  private answered(params: Loose): void {
    const { response } = params
    const request = this.asked.get(text(params['requestId']))
    if (!isLoose(response) || request === undefined || !request.own) return
    const status = Number(response['status'])
    if (status >= 400)
      this.tell('request', `a request failed: ${request.method} ${request.path} ${status}`)
  }

  private failed(params: Loose): void {
    const id = text(params['requestId'])
    const request = this.out.get(id)
    if (request?.own === true && params['canceled'] !== true)
      this.tell(
        'request',
        `a request failed: ${request.method} ${request.path} (${text(params['errorText'])})`,
      )
    this.done(id)
  }

  /** The page itself went on: what the one before was waiting for is nobody's now. */
  private went(params: Loose): void {
    const { frame } = params
    if (!isLoose(frame) || frame['parentId'] !== undefined) return
    this.url = text(frame['url'])
    this.out.clear()
    this.dialog = null
    for (const look of this.waiting) look()
  }

  private threw(params: Loose): void {
    const details = params['exceptionDetails']
    if (!isLoose(details)) return
    const { exception } = details
    const said = isLoose(exception) ? text(exception['description']) : ''
    const [first = ''] = (said || text(details['text'])).split('\n')
    const at = `${pathOf(text(details['url']))}:${Number(details['lineNumber'] ?? 0) + 1}`
    this.tell('console', `an error in the page: ${clipped(first, 200)} (${at})`)
  }

  private logged(params: Loose): void {
    const { type, args } = params
    if ((type !== 'error' && type !== 'warning') || !Array.isArray(args)) return
    const said = args.map((one) => (isLoose(one) ? spoken(one) : '')).join(' ')
    this.tell('console', `the console, ${type}: ${clipped(said.split('\n')[0] ?? '', 200)}`)
  }

  private tell(kind: string, said: string): void {
    const like = this.notices.filter((one) => one.kind === kind)
    if (like.length < MOST && !like.some((one) => one.text === said))
      this.notices.push({ kind, text: said })
  }

  /** A dialog answered for the agent, told to it. */
  answeredDialog({ kind, text: said }: Dialog, answer: DialogAnswer): void {
    if (kind === 'alert') this.tell('dialog', `an alert: "${clipped(said, 300)}"`)
    else if (kind === 'beforeunload')
      this.tell('dialog', 'the page asked whether to leave with changes unsaved: left')
    else {
      const how = answer.accept ? `OK${answer.text === null ? '' : `, "${answer.text}"`}` : 'Cancel'
      const hint = answer.accept ? '' : ' (to agree, do it again with `dialog`: "accept")'
      this.tell('dialog', `a ${kind}: "${clipped(said, 300)}", answered ${how}${hint}`)
    }
  }

  /** What was told since it was last asked. */
  drain(): readonly Notice[] {
    const told = this.notices
    this.notices = []
    return told
  }

  /** The windows the page opened since it was last asked, by their addresses. */
  opened(): readonly string[] {
    const found = this.windows.map(({ url }) => url)
    this.windows = []
    return found
  }

  /** The requests an act since `from` is worth waiting for, and until when the longest. */
  private awaited(from: number): { readonly until: number } | null {
    let until = 0
    for (const { at, own } of this.out.values()) {
      if (at >= from) until = Math.max(until, at + (own ? OWN_MS : OTHER_MS))
    }
    return until > this.now() ? { until } : null
  }

  /** Until what the page asked for since `from` is answered, or waited for long enough: whether
   *  there was anything to wait for. */
  async quiet(from: number): Promise<boolean> {
    if (this.awaited(from) === null) return false
    await new Promise<void>((done) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const look = (): void => {
        clearTimeout(timer)
        const left = this.awaited(from)
        if (left !== null) {
          timer = setTimeout(look, left.until - this.now() + 1)
          return
        }
        this.waiting.delete(look)
        done()
      }
      this.waiting.add(look)
      look()
    })
    return true
  }

  /** The request the page has waited longest for since `from`, in words; null with none. */
  stillOut(from: number): string | null {
    const left = [...this.out.values()].filter(({ at, own }) => at >= from && own)
    const [first] = left.toSorted((a, b) => a.at - b.at)
    if (first === undefined) return null
    const seconds = ((this.now() - first.at) / 1000).toFixed(1)
    return `still loading: ${first.method} ${first.path}, ${seconds} s so far; \`wait_for\` what it brings`
  }
}
