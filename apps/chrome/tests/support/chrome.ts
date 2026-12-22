/**
 * A Chrome of the test's own with the extension's e2e build in it, driven from outside through one
 * page of the extension (`bench/`). Chrome is started with no switch that keeps pages out of sight
 * awake (`--disable-background-timer-throttling` and its like, which browser drivers add by
 * themselves): a person's Chrome has none, and most of what goes wrong in a tab behind another
 * goes wrong for the lack of them. Nothing is ever attached to the pages under test.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { EXTENSION_ID } from '../../src/manifest.ts'

const EXTENSION = process.env['LOCALIX_E2E_DIST'] ?? resolve(import.meta.dirname, '../../dist-e2e')
const BENCH = `chrome-extension://${EXTENSION_ID}/tests/support/bench/bench.html`

/** Chrome for Testing, as the workspace's Playwright installed it: a branded Chrome loads no
 *  unpacked extension from its command line. */
async function program(): Promise<string> {
  const named = process.env['LOCALIX_E2E_CHROME']
  if (named !== undefined) return named
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  const found = [...new Bun.Glob('chromium-*').scanSync({ cwd: cache, onlyFiles: false })]
    .toSorted((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((name) =>
      join(
        cache,
        name,
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      ),
    )
  for (const path of found) if (await Bun.file(path).exists()) return path
  throw new Error('no Chrome for Testing: `bunx playwright install chromium`')
}

/** What a command of the protocol answers, as far as the bench reads it. */
interface Reply {
  readonly result?: { readonly value?: unknown }
  readonly exceptionDetails?: {
    readonly text: string
    readonly exception?: { readonly description?: string }
  }
}

/** One page's debugging connection: the bench's alone. */
export class Remote {
  private next = 0
  private readonly waiting = new Map<
    number,
    (reply: { readonly result?: Reply; readonly error?: unknown }) => void
  >()
  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const reply = JSON.parse(String(event.data)) as { id?: number }
      if (reply.id === undefined) return
      this.waiting.get(reply.id)?.(reply as never)
      this.waiting.delete(reply.id)
    })
  }
  static async open(url: string): Promise<Remote> {
    const socket = new WebSocket(url)
    await new Promise((done, failed) => {
      socket.addEventListener('open', done, { once: true })
      socket.addEventListener('error', failed, { once: true })
    })
    return new Remote(socket)
  }
  send(method: string, params: object = {}): Promise<Reply> {
    return new Promise((done, failed) => {
      const id = ++this.next
      this.waiting.set(id, (reply) =>
        reply.error === undefined
          ? done(reply.result ?? {})
          : failed(new Error(JSON.stringify(reply.error))),
      )
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async evaluate<T>(expression: string): Promise<T> {
    const said = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (said.exceptionDetails)
      throw new Error(said.exceptionDetails.exception?.description ?? said.exceptionDetails.text)
    return said.result?.value as T
  }
  close(): void {
    this.socket.close()
  }
}

interface Answer {
  readonly text: string
  readonly isError: boolean
  readonly images?: readonly { readonly data: string; readonly mimeType: string }[]
  readonly ms: number
}

export class Browser {
  private constructor(
    private readonly child: Bun.Subprocess,
    private readonly profile: string,
    readonly port: number,
    private readonly bench: Remote,
  ) {}

  static async start(options: { readonly headless?: boolean } = {}): Promise<Browser> {
    const profile = await mkdtemp(join(tmpdir(), 'localix-chrome-'))
    const child = Bun.spawn(
      [
        await program(),
        ...(options.headless === false ? [] : ['--headless=new']),
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        `--load-extension=${EXTENSION}`,
        '--window-size=1280,860',
        '--no-first-run',
        '--no-default-browser-check',
        '--password-store=basic',
        '--use-mock-keychain',
        'about:blank',
      ],
      { stdout: 'ignore', stderr: 'ignore' },
    )
    const port = await until(async () =>
      Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]),
    )
    const page = await until(async () => {
      const made = await fetch(`http://127.0.0.1:${port}/json/new?${BENCH}`, { method: 'PUT' })
      return (await made.json()) as { webSocketDebuggerUrl: string }
    })
    const bench = await Remote.open(page.webSocketDebuggerUrl)
    await until(
      async () =>
        (await bench.evaluate<boolean>('typeof bench === "object"')) ||
        Promise.reject(new Error('no bench')),
    )
    return new Browser(child, profile, port, bench)
  }

  /** An expression in the extension's own page: `chrome.*` is there. */
  evaluate<T>(expression: string): Promise<T> {
    return this.bench.evaluate<T>(expression)
  }

  /** A caller of the hands, beside `tab` or with tabs of its own. */
  async caller(name: string, tab: number | null = null) {
    await this.evaluate(`bench.make(${JSON.stringify(name)}, ${tab})`)
    return (input: object): Promise<Answer> =>
      this.evaluate(`bench.call(${JSON.stringify(name)}, ${JSON.stringify(input)})`)
  }

  /** A window of the person's at `url`, loaded: its tab, with another in front of it when it is to
   *  be `behind` one. */
  openWindow(url: string, behind = false): Promise<number> {
    return this.evaluate(`bench.openWindow(${JSON.stringify(url)}, ${behind})`)
  }

  /** The window of `tab` closed, with every tab in it. */
  closeWindowOf(tab: number): Promise<void> {
    return this.evaluate(`bench.closeWindowOf(${tab})`)
  }

  /** What the page of `tab` saw happen (its \`saw\`), read in the page's own world. */
  saw(tab: number): Promise<unknown> {
    return this.evaluate(`bench.saw(${tab})`)
  }

  async close(): Promise<void> {
    this.bench.close()
    this.child.kill()
    await this.child.exited
    await rm(this.profile, { recursive: true, force: true })
  }
}

/** `look` tried again until it answers, for at most ten seconds. */
async function until<T>(look: () => Promise<T>): Promise<T> {
  const last = performance.now() + 10_000
  for (;;) {
    try {
      return await look()
    } catch (error) {
      if (performance.now() > last) throw error
      await Bun.sleep(50)
    }
  }
}
