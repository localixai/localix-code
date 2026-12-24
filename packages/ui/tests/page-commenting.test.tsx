/**
 * Commenting on a page as a person does it (TERM-173): the mode turned on and let go, one comment
 * after another without turning it on again, an element pressed again opening its own comment, and
 * the page's numbers following the message's draft, whoever changes it.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import type { MessageWays, Sent } from '../src/lib/message-ways.ts'
import { useMessageWays } from '../src/lib/message-ways.ts'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { WebPagesContext } from '../src/web/web-context.ts'
import { WebDoc } from '../src/web/web-doc.tsx'
import type {
  PageMarks,
  PagePlace,
  PageStands,
  PageState,
  PickedElement,
  WebPages,
} from '../src/web/web-pages.ts'
import { openPage, typeInto } from './support/page.ts'

const window = openPage()
afterAll(() => window.close())
Object.assign(globalThis, {
  requestAnimationFrame: (run: (at: number) => void) => setTimeout(() => run(0), 0),
  cancelAnimationFrame: (frame: number) => clearTimeout(frame),
})
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.replaceChildren()
})

const AT = 'http://localhost:3000/'
const state: PageState = {
  url: AT,
  title: 'Shop',
  loading: false,
  back: false,
  forward: false,
  failed: null,
  epoch: 'e1',
}

/** The platform's pages, showing `state`, but for what a test takes over. */
const pagesWith = (own: Partial<WebPages>): WebPages => ({
  open: () => undefined,
  close: () => undefined,
  place: () => undefined,
  go: () => undefined,
  follow: (_id, heard) => {
    heard(state)
    return () => undefined
  },
  find: () => Promise.resolve({ at: 0, total: 0 }),
  size: () => undefined,
  pick: () => new Promise(() => undefined),
  marks: () => undefined,
  unpick: () => undefined,
  live: () => [],
  ...own,
})

async function draw(pages: WebPages, host: UiHost, beside: ReactNode = null) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <SlotsProvider value={{}}>
          <WebPagesContext.Provider value={pages}>
            <WebDoc id="p" url={AT} />
            {beside}
          </WebPagesContext.Provider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return node
}

const newStore = () =>
  createPageStore({
    post: () => undefined,
    saved: null,
    save: () => undefined,
  })

const elementAt = (selector: string): PickedElement => ({
  element: {
    role: 'button',
    name: selector.slice(1),
    selector,
    text: '',
    html: '',
    box: { x: 0, y: 0, width: 1, height: 1 },
    viewport: { width: 1, height: 1 },
  },
  url: AT,
  title: 'Shop',
  epoch: 'e1',
})

test('Comment on an Element pressed again lets the pick go, and the page is the person’s again', async () => {
  const ended: string[] = []
  const picks: ((picked: PickedElement | null) => void)[] = []
  const pages = pagesWith({
    pick: () => new Promise((done) => picks.push(done)),
    unpick: (id) => void ended.push(id),
  })
  const node = await draw(pages, newStore().host)
  const comment = node.querySelector<HTMLButtonElement>('[aria-label="Comment on an Element"]')
  const press = () => act(async () => comment?.click())
  await press()
  expect(comment?.getAttribute('aria-pressed')).toBe('true')
  expect(node.textContent).toContain('Click what to change')
  await press()
  expect(ended).toEqual(['p'])
  expect(comment?.getAttribute('aria-pressed')).toBe('false')
  expect(node.textContent).not.toContain('Click what to change')
  // Pressed once more it picks anew, and the end of the one let go says nothing of this one.
  await press()
  expect(picks.length).toBe(2)
  await act(async () => picks[0]?.(null))
  expect(comment?.getAttribute('aria-pressed')).toBe('true')
})

test('the mode stays on: one comment after another, and an element pressed again opens its own', async () => {
  const picks: ((picked: PickedElement | null) => void)[] = []
  const shown: PageMarks[] = []
  const pages = pagesWith({
    pick: () => new Promise((done) => picks.push(done)),
    marks: (_id, marks) => void shown.push(marks),
  })
  const store = newStore()
  const notes = () => {
    const { parts } = store.host.readDraft(store.host.draftKey?.() ?? '')
    return parts.map((part) =>
      part.kind === 'ref' && part.ref.kind === 'element' ? part.ref.note : null,
    )
  }
  const node = await draw(pages, store.host)
  const field = () => node.querySelector<HTMLTextAreaElement>('textarea[aria-label="Comment"]')
  const type = (words: string) => act(async () => typeInto(field() as HTMLTextAreaElement, words))
  const pick = (selector: string) => act(async () => picks.at(-1)?.(elementAt(selector)))
  await act(async () =>
    node.querySelector<HTMLButtonElement>('[aria-label="Comment on an Element"]')?.click(),
  )
  await pick('#pay')
  expect(shown.at(-1)).toEqual({ marks: [], on: '#pay' })
  await type('Bigger')
  await act(async () =>
    node.querySelector<HTMLButtonElement>('[aria-label="Add Comment"]')?.click(),
  )
  expect(notes()).toEqual(['Bigger'])
  // Still on, with nothing to press first: the next element, and what was typed is kept as
  // another is pressed instead.
  expect(shown.at(-1)).toEqual({
    marks: [{ n: 1, selector: '#pay' }],
    on: null,
  })
  await pick('#name')
  await type('Shorter')
  await pick('#pay')
  expect(notes()).toEqual(['Bigger', 'Shorter'])
  expect(field()?.value).toBe('Bigger')
  await type('Smaller')
  await act(async () =>
    node.querySelector<HTMLButtonElement>('[aria-label="Save Comment"]')?.click(),
  )
  expect(notes()).toEqual(['Smaller', 'Shorter'])
  await pick('#pay')
  await act(async () =>
    node.querySelector<HTMLButtonElement>('[aria-label="Delete Comment"]')?.click(),
  )
  expect(notes()).toEqual(['Shorter'])
  expect(shown.at(-1)).toEqual({
    marks: [{ n: 1, selector: '#name' }],
    on: null,
  })
  // The message sent, or its chip taken out: nothing is left on the page.
  await act(async () =>
    store.host.writeDraft(store.host.draftKey?.() ?? '', {
      text: '',
      parts: [],
    }),
  )
  expect(shown.at(-1)).toEqual({ marks: [], on: null })
})

/** Boxes by an element's class, as a layout would give them; the returned call ends it. */
function laidOut(boxes: Readonly<Record<string, readonly [number, number, number, number]>>) {
  const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect')
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const [x, y, width, height] = boxes[this.className] ?? [0, 0, 0, 0]
    return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect
  }
  return () => {
    Reflect.deleteProperty(HTMLElement.prototype, 'getBoundingClientRect')
    if (own !== undefined)
      Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', own)
  }
}

/** Pages that are cut, their picks answered by hand, and each place they were given. */
function cutPages() {
  const picks: ((picked: PickedElement | null) => void)[] = []
  const placed: (PagePlace | null)[] = []
  const hearers: ((at: PageStands) => void)[] = []
  const pages = pagesWith({
    pick: () => new Promise((done) => picks.push(done)),
    place: (_id, place) => void placed.push(place),
    over: {
      stands: (_id, heard) => {
        hearers.push(heard)
        return () => undefined
      },
    },
  })
  return { pages, picks, placed, stands: (at: PageStands) => hearers.at(-1)?.(at) }
}

const named = (node: Element, label: string) =>
  [...node.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent?.trim()) === label,
  )

test('where the platform cuts the page, the note is at its element and the opening is on the note', async () => {
  const { pages, picks, placed, stands } = cutPages()
  // The slot is 800 by 600 at the window's 200, 100, and the page is its whole.
  const ended = laidOut({
    'lx-web-slot': [200, 100, 800, 600],
    'lx-web-frame': [200, 100, 800, 600],
    'lx-web-over': [300, 340, 300, 90],
  })
  try {
    const node = await draw(pages, newStore().host)
    await act(async () => named(node, 'Comment on an Element')?.click())
    const pay = elementAt('#pay')
    const element = {
      ...pay.element,
      box: { x: 100, y: 200, width: 120, height: 40 },
      viewport: { width: 800, height: 600 },
    }
    await act(async () => picks.at(-1)?.({ ...pay, element }))
    const note = node.querySelector<HTMLElement>('.lx-web-over')
    expect(note?.querySelector('textarea')).not.toBeNull()
    expect(note?.style.translate).toBe('100px 240px')
    expect(placed.at(-1)).toMatchObject({
      still: false,
      dim: false,
      cuts: [{ x: 300, y: 340, width: 300, height: 90 }],
    })
    // The page scrolled under it; a word late of another element moves nothing.
    const box = { x: 100, y: 50, width: 120, height: 40 }
    stands({ on: '#pay', box, width: 800 })
    stands({ on: '#name', box: { ...box, y: 400 }, width: 800 })
    stands({ on: '#pay', box: null, width: 800 })
    expect(note?.style.translate).toBe('100px 90px')
    await act(async () => named(node, 'Cancel')?.click())
    expect(node.querySelector('.lx-web-over')).toBeNull()
  } finally {
    ended()
  }
})

/** A composer's side of the message `id`, noting what is asked of it. */
function Message({ id, ways }: { readonly id: string; readonly ways: MessageWays }) {
  useMessageWays(id, ways)
  return null
}

test('the comments go from the page: sent and said so, or to the message where they wait', async () => {
  const { pages, picks } = cutPages()
  const store = newStore()
  const key = store.host.draftKey?.() ?? ''
  const asked: string[] = []
  let goes: Sent | null = null
  const ways = {
    send: () => (asked.push('send'), goes),
    show: () => void asked.push('show'),
  }
  const node = await draw(pages, store.host, <Message id={key} ways={ways} />)
  const start = () => act(async () => named(node, 'Comment on an Element')?.click())
  await start()
  expect(named(node, 'Send')).toBeUndefined()
  await act(async () => picks.at(-1)?.(elementAt('#pay')))
  const field = node.querySelector<HTMLTextAreaElement>('textarea[aria-label="Comment"]')
  await act(async () => typeInto(field as HTMLTextAreaElement, 'Bigger'))
  await act(async () => named(node, 'Add Comment')?.click())
  expect(node.textContent).toContain('1 comment in your message')
  // It cannot go now: the person is brought to where it waits.
  await act(async () => named(node, 'Send')?.click())
  expect(asked).toEqual(['send', 'show'])
  expect(node.querySelector('.lx-web-pill')).toBeNull()
  await start()
  await act(async () => named(node, 'To Message')?.click())
  expect(asked.at(-1)).toBe('show')
  await start()
  goes = 'later'
  await act(async () => named(node, 'Send')?.click())
  expect(node.querySelector('.lx-web-pill')?.textContent).toBe('Queued until the turn ends')
})
