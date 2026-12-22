/**
 * What a test's page said and asked of the network, in order and with its moment, kept from the
 * first `follow` on: its console, its errors, each request with its answer or its failure, each
 * socket with its frames and its end. A test that gives up on the page says it (`toldBy`), so a
 * run that failed once can be read without being run again.
 */
import type { Page } from '@playwright/test'

/** The most lines kept of one page: its last ones. */
const MOST = 120
/** The most of a frame or a line of the console that is told. */
const WIDE = 160

const pages = new WeakMap<Page, string[]>()

const wide = (text: string): string => text.slice(0, WIDE)

/** An address without its query, which holds a ticket. */
const placeOf = (url: string): string => url.split('?')[0] ?? url

export function follow(page: Page): void {
  if (pages.has(page)) return
  const lines: string[] = []
  pages.set(page, lines)
  const from = Date.now()
  const say = (line: string): void => {
    lines.push(`${String(Date.now() - from)} ms ${line}`)
    if (lines.length > MOST) lines.shift()
  }
  page.on('console', (message) => say(`console ${message.type()}: ${wide(message.text())}`))
  page.on('pageerror', (error) => say(`error: ${wide(error.message)}`))
  page.on('crash', () => say('the page crashed'))
  page.on('request', (asked) => say(`asked ${asked.method()} ${placeOf(asked.url())}`))
  page.on('response', (answer) =>
    say(`answered ${String(answer.status())} ${placeOf(answer.url())}`),
  )
  page.on('requestfailed', (asked) =>
    say(`failed ${placeOf(asked.url())}: ${asked.failure()?.errorText ?? 'no reason'}`),
  )
  page.on('websocket', (socket) => {
    const at = placeOf(socket.url())
    const frame = (way: string) => (data: { readonly payload: string | Buffer }) =>
      say(
        `${way} ${at}: ${typeof data.payload === 'string' ? wide(data.payload) : `${String(data.payload.length)} bytes`}`,
      )
    say(`socket ${at}`)
    socket.on('framesent', frame('sent'))
    socket.on('framereceived', frame('heard'))
    socket.on('socketerror', (error) => say(`socket ${at} failed: ${error}`))
    socket.on('close', () => say(`socket ${at} closed`))
  })
}

/** What `page` said and asked since it is followed, a line each. */
export const toldBy = (page: Page): string => (pages.get(page) ?? ['nothing']).join('\n')
