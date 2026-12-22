/**
 * A web page around what the platform draws: a page that did not come says why and what to press, a
 * file goes to the person's browser alone, an address of this device opened beside another computer
 * says so; the page's own view waits for its first load; and on a phone the head is the address.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { onThisDevice, openlySent } from '../src/web/page-address.ts'
import { PageHead } from '../src/web/page-head.tsx'
import { WebPagesContext } from '../src/web/web-context.ts'
import { WebBar } from '../src/web/web-bar.tsx'
import { WebDoc } from '../src/web/web-doc.tsx'
import { WebFoot } from '../src/web/web-foot.tsx'
import type { Going, PagePlace, PageState, PickedElement, WebPages } from '../src/web/web-pages.ts'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (id) => page.cancelAnimationFrame(id as never)
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const AT = 'http://localhost:3000/'
const loading: PageState = {
  url: AT,
  title: '',
  loading: true,
  back: false,
  forward: false,
  failed: null,
  epoch: null,
}

/** The platform's pages, whose state the test tells. */
function platform(first: PageState) {
  const went: Going[] = []
  const places: (PagePlace | null)[] = []
  const heard: { now: ((state: PageState) => void) | null } = { now: null }
  const pages: WebPages = {
    open: () => undefined,
    close: () => undefined,
    place: (_id, place) => void places.push(place),
    go: (_id, where) => void went.push(where),
    follow: (_id, listener) => {
      heard.now = listener
      listener(first)
      return () => undefined
    },
    find: () => Promise.resolve({ at: 0, total: 0 }),
    size: () => undefined,
    pick: () => Promise.resolve(null),
    unpick: () => undefined,
    live: () => [],
  }
  return { pages, went, places, tell: (state: PageState) => act(async () => heard.now?.(state)) }
}

const host = { post: () => undefined, signal: () => undefined } as unknown as UiHost
const FAR: MachinesSlot = {
  list: [{ id: 'm1', name: 'Studio', detail: '', way: 'relay' }],
  current: 'm1',
  pick: () => undefined,
}

async function draw(pages: WebPages, what: ReactNode, machines?: MachinesSlot) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <SlotsProvider value={machines ? { machines } : {}}>
          <WebPagesContext.Provider value={pages}>{what}</WebPagesContext.Provider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return node
}

const doc = <WebDoc id="p" url={AT} />
const pressed = (node: Element, name: string) =>
  [...node.querySelectorAll('button')].find((each) => each.textContent?.trim() === name)

test('a page that did not come says why, and is tried again or opened outside', async () => {
  const { pages, went, tell } = platform(loading)
  const node = await draw(pages, doc)
  expect(node.querySelector('[role="progressbar"]')).not.toBeNull()
  await tell({ ...loading, loading: false, failed: 'No server answered at this address.' })
  expect(node.querySelector('[role="alert"]')?.textContent).toBe(
    'No server answered at this address.',
  )
  expect(node.querySelector('[role="progressbar"]')).toBeNull()
  await act(async () => pressed(node, 'Try Again')?.click())
  expect(went).toEqual([{ url: AT }])
  const out = [...node.querySelectorAll('.lx-web-failed a')].at(0)
  expect(out?.getAttribute('href')).toBe(AT)
  expect(out?.hasAttribute('data-lx-asked')).toBe(true)
  // On this very computer the address is right: nothing more is said of it.
  expect(node.textContent).not.toContain('this device’s own')
})

test('an address of this device, opened beside another computer, says whose it is', async () => {
  const { pages } = platform({ ...loading, loading: false, failed: 'No server answered.' })
  const node = await draw(pages, doc, FAR)
  expect(node.textContent).toContain('A server on Studio is opened there.')
})

test('Comment on an Element pressed again lets the pick go, and the page is the person’s again', async () => {
  const { pages: some } = platform({ ...loading, loading: false, epoch: 'e1' })
  const ended: string[] = []
  const picks: ((picked: PickedElement | null) => void)[] = []
  const pages: WebPages = {
    ...some,
    pick: () => new Promise((done) => picks.push(done)),
    unpick: (id) => void ended.push(id),
  }
  const node = await draw(pages, doc)
  const comment = node.querySelector<HTMLButtonElement>('[aria-label="Comment on an Element"]')
  const press = () => act(async () => comment?.click())
  await press()
  expect(comment?.getAttribute('aria-pressed')).toBe('true')
  expect(node.textContent).toContain('Click an element in the page.')
  await press()
  expect(ended).toEqual(['p'])
  expect(comment?.getAttribute('aria-pressed')).toBe('false')
  expect(node.textContent).not.toContain('Click an element in the page.')
  // Pressed once more it picks anew, and the end of the one let go says nothing of this one.
  await press()
  expect(picks.length).toBe(2)
  await act(async () => picks[0]?.(null))
  expect(comment?.getAttribute('aria-pressed')).toBe('true')
})

test('the page’s bar, over it or under it on a phone, goes back, forward, and reloads or stops', async () => {
  const went: Going[] = []
  const bar = (state: PageState) => ({
    state,
    go: (where: Going) => void went.push(where),
    size: null,
    sized: () => undefined,
    finding: false,
    find: () => undefined,
    commenting: false,
    comment: () => undefined,
    page: 'p',
  })
  const { pages } = platform(loading)
  for (const Bar of [WebBar, WebFoot]) {
    went.length = 0
    const node = await draw(
      pages,
      <>
        <Bar {...bar({ ...loading, back: true })} />
        <Bar {...bar({ ...loading, loading: false, forward: true })} />
      </>,
    )
    const steps = [...node.querySelectorAll('[role="toolbar"]')].map((each) =>
      [...each.querySelectorAll('button')].slice(0, 3),
    )
    const said = steps.map((step) =>
      step.map((each) => `${each.getAttribute('aria-label')}${each.disabled ? ' off' : ''}`),
    )
    expect(said).toEqual([
      ['Back', 'Forward off', 'Stop'],
      ['Back off', 'Forward', 'Reload'],
    ])
    await act(async () => steps.flat().forEach((each) => each.click()))
    expect(went).toEqual(['back', 'stop', 'forward', 'reload'])
    await act(async () => root?.unmount())
  }
})

test('Page Size says whether a size is chosen, and opens its menu', async () => {
  const { pages } = platform({ ...loading, loading: false, epoch: 'e1' })
  const node = await draw(pages, doc)
  const size = node.querySelector<HTMLButtonElement>('[aria-label="Page Size"]')
  expect(size?.title).toBe('Page Size')
  expect(size?.className).toBe('lx-icon-button lx-icon-button-md')
  expect(size?.getAttribute('aria-pressed')).toBe('false')
  expect(size?.getAttribute('aria-haspopup')).toBe('menu')
  await act(async () => size?.click())
  expect(size?.getAttribute('aria-expanded')).toBe('true')
})

test('a file is the browser’s: its name, and no Try Again', async () => {
  const { pages } = platform({ ...loading, loading: false, failed: 'a file', file: 'app.apk' })
  const node = await draw(pages, doc)
  expect(node.querySelector('[role="alert"]')?.textContent).toBe('app.apk')
  expect(pressed(node, 'Try Again')).toBeUndefined()
  expect(node.querySelector('.lx-web-failed a')?.textContent).toBe('Open in Browser')
})

test('a file a page led to is a row over it, and goes once hidden', async () => {
  const offer = { url: 'http://localhost:3000/a.zip', name: 'a.zip' }
  const { pages } = platform({ ...loading, loading: false, epoch: 'e1', offer })
  const node = await draw(pages, doc)
  const row = node.querySelector('[role="status"]')
  expect(row?.textContent).toContain('a.zip')
  expect(row?.querySelector('a')?.getAttribute('href')).toBe(offer.url)
  await act(async () => row?.querySelector('button')?.click())
  expect(node.querySelector('[role="status"]')).toBeNull()
})

test('another page drawn in the same place opens at its own address', async () => {
  const opened: string[] = []
  const { pages: some } = platform(loading)
  const pages = { ...some, open: (id: string, url: string) => void opened.push(`${id} ${url}`) }
  const node = await draw(pages, doc)
  const next = 'https://accounts.test/authorize'
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <SlotsProvider value={{}}>
          <WebPagesContext.Provider value={pages}>
            <WebDoc id="p2" url={next} />
          </WebPagesContext.Provider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  expect(node.querySelector('.lx-web-doc')).not.toBeNull()
  expect(opened).toEqual([`p ${AT}`, `p2 ${next}`])
})

test('a phone’s head is the title over its site, and the address once pressed', async () => {
  const shown = { ...loading, url: 'http://192.168.1.20:3000/', title: 'Shop', loading: false }
  const { pages, went } = platform(shown)
  const node = await draw(pages, <PageHead id="p" url={AT} />)
  expect(node.querySelector('.lx-web-title')?.textContent).toBe('Shop')
  expect(node.querySelector('.lx-web-host')?.textContent).toBe('Not Encrypted · 192.168.1.20:3000')
  await act(async () => node.querySelector('button')?.click())
  const field = node.querySelector('input')
  if (field === null) throw new Error('no address field')
  expect(field.value).toBe(shown.url)
  await act(async () => typeInto(field, 'acme.dev'))
  await act(async () => {
    field.dispatchEvent(
      new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
    )
  })
  expect(went).toEqual([{ url: 'https://acme.dev' }])
})

test('what is sent openly is said, but for this device’s own servers', () => {
  expect(openlySent('http://192.168.1.20/')).toBe(true)
  expect(openlySent('https://acme.dev/')).toBe(false)
  for (const own of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://[::1]:80/']) {
    expect(onThisDevice(own)).toBe(true)
    expect(openlySent(own)).toBe(false)
  }
  expect(onThisDevice('http://localhost.acme.dev/')).toBe(false)
})
