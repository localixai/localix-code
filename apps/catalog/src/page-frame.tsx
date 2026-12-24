/**
 * A web page as a document, alone (`?page=<state>`, TERM-136): the ui's own `WebDoc` over the whole
 * frame, given a stand-in for the platform's pages that lays a drawn site where the native view
 * would lie (`place`), so the bar, its rows and the page's place are seen as the Mac shows them.
 * Each state is reached as a person reaches it, by pressing the bar's controls and typing; `working`
 * is a page an agent acts in; on a phone's width it stands under its sheet's head; `browser` is the tab where the platform shows no pages.
 */
import type { FindAsk, Found, PageCut, PagePlace, PageState, WebPages } from '@localix-code/ui'
import { HostProvider, WebPagesContext, createPageStore, pageWorkBegins } from '@localix-code/ui'
import { PageHead, SheetHeadRow, WebDoc } from '@localix-code/ui/catalog'
import { createRoot } from 'react-dom/client'

import { drawn } from './frame.tsx'
import { SITE } from './page-site.ts'

const AT = 'http://localhost:5173/settings/profile'
const LONG = `${AT}?tab=notifications&utm_source=newsletter&utm_medium=email&utm_campaign=december-release-notes-and-a-very-long-name`

/** The load the stand-in's page shows, as the Mac's pages name one (`epoch.rs`). */
const EPOCH = '5f1c2a9e3b7d4e21-1'

const loaded: PageState = {
  url: AT,
  title: 'Profile · Acme Console',
  loading: false,
  back: true,
  forward: false,
  failed: null,
  epoch: EPOCH,
}

/** Each state: what the page says, and what is pressed and typed to reach the rest. */
interface PageFrame {
  readonly state: PageState | null
  readonly press?: readonly string[]
  readonly typed?: string
  readonly enter?: boolean
  readonly picks?: boolean
  /** An agent acts in the page: the bar offers Stop the Agent. */
  readonly working?: boolean
}

const STATES: Readonly<Record<string, PageFrame>> = {
  loaded: { state: loaded },
  loading: { state: { ...loaded, loading: true, title: '' } },
  failed: {
    state: {
      ...loaded,
      title: '',
      failed: 'No server answered at this address.',
    },
  },
  file: {
    state: {
      ...loaded,
      url: 'http://192.168.1.20:8099/localix-code.apk',
      title: '',
      failed: 'localix-code.apk is a file. Your browser can download it.',
      file: 'localix-code.apk',
    },
  },
  offer: {
    state: {
      ...loaded,
      offer: { url: `${AT}/export.csv`, name: 'export-december.csv' },
    },
  },
  'not-encrypted': {
    state: { ...loaded, url: 'http://192.168.1.20:3000/', title: 'Shop' },
  },
  more: { state: loaded, press: ['More'] },
  'address-edited': { state: loaded, press: ['localhost'] },
  'size-menu': { state: loaded, press: ['Page Size'] },
  sized: { state: loaded, press: ['Page Size', 'Phone'] },
  find: { state: loaded, press: ['Find'], typed: 'save' },
  picking: { state: loaded, press: ['Comment on an Element'] },
  comment: {
    state: loaded,
    press: ['Comment on an Element'],
    picks: true,
    typed: 'Make this the primary action and keep it in view',
  },
  /** One comment made: where it goes from here. */
  commented: {
    state: loaded,
    press: ['Comment on an Element'],
    picks: true,
    typed: 'Make this the primary action',
    enter: true,
  },
  'address-wrong': {
    state: loaded,
    press: ['Address'],
    typed: 'acme settings',
    enter: true,
  },
  'long-address': { state: { ...loaded, url: LONG } },
  working: { state: loaded, working: true },
  browser: { state: null },
}

/** The element the stand-in's pick answers: the drawn site's Save Changes, as the Mac takes it. */
const SAVE_CHANGES = {
  role: 'button',
  name: 'Save Changes',
  selector: '#save',
  text: 'Save Changes',
  html: '<button id="save" type="submit">Save Changes</button>',
  box: { x: 32, y: 412, width: 132, height: 36 },
  viewport: { width: 1024, height: 720 },
}

/** Find answers the first of three matches, or nothing once closed. */
const FOUND: { readonly [K in FindAsk['type']]: Found } = {
  query: { at: 1, total: 3 },
  step: { at: 1, total: 3 },
  close: { at: 0, total: 0 },
}
const find = (_id: string, ask: FindAsk): Promise<Found> => Promise.resolve(FOUND[ask.type])

/** A rounded rectangle as a path's words. */
const shape = ({ x, y, width, height, radius: r }: PageCut) =>
  `M${x + r} ${y}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}` +
  `a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - width}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - height}` +
  `a${r} ${r} 0 0 1 ${r} ${-r}z`

/** The stand-in: the site drawn in a box of its own, moved where the page is placed. */
function standIn(frame: PageFrame & { readonly state: PageState }): WebPages {
  // A document of its own, as the platform's page is: nothing of it is the window's.
  const view = document.body.appendChild(document.createElement('iframe'))
  view.className = 'catalog-site'
  view.hidden = true
  view.title = 'Page'
  view.srcdoc = SITE
  // Drawn: its site is there and the ui has given it its place.
  const shown = (async () => {
    while (view.clientWidth === 0 || !view.contentDocument?.querySelector('#save')) await drawn()
  })()
  // Cut where the ui stands over it, as the Mac's shell cuts it (`slot.rs`).
  const place = (_id: string, at: PagePlace | null) => {
    view.hidden = at === null
    if (at === null) return
    const { x, y, width, height, cuts = [], dim = false } = at
    const whole = shape({ x: 0, y: 0, width, height, radius: 0 })
    const holes = cuts.map((cut) => shape({ ...cut, x: cut.x - x, y: cut.y - y }))
    Object.assign(view.style, {
      left: `${x}px`,
      top: `${y}px`,
      width: `${width}px`,
      height: `${height}px`,
      opacity: dim ? '0.4' : '',
      clipPath: cuts.length === 0 ? '' : `path(evenodd, "${whole}${holes.join('')}")`,
    })
  }
  // The element where the drawn site has it now.
  const standing = () => {
    const save = view.contentDocument?.querySelector(SAVE_CHANGES.selector)?.getBoundingClientRect()
    if (save === undefined) return SAVE_CHANGES
    const { x, y, width, height } = save
    const viewport = { width: view.clientWidth, height: view.clientHeight }
    return { ...SAVE_CHANGES, box: { x, y, width, height }, viewport }
  }
  const pressed = new Set<string>()
  const opened = new Set<string>()
  return {
    open: (id) => void opened.add(id),
    close: (id) => void opened.delete(id),
    place,
    go: () => undefined,
    follow: (_id, heard) => {
      heard(frame.state)
      return () => undefined
    },
    find,
    size: () => undefined,
    // One press: the pick that waits after it is never answered.
    pick: () =>
      frame.picks === true && !pressed.has('pick') && pressed.add('pick')
        ? shown.then(() => ({
            element: standing(),
            url: frame.state.url,
            title: frame.state.title,
            epoch: EPOCH,
          }))
        : new Promise(() => undefined),
    marks: () => undefined,
    unpick: () => undefined,
    over: { stands: () => () => undefined },
    live: () => [...opened],
  }
}

const named = (name: string): HTMLElement | undefined =>
  Array.from(
    document.querySelectorAll<HTMLElement>('button, input, [role="menuitem"], [role="option"]'),
  ).find((node) => (node.getAttribute('aria-label') ?? node.textContent ?? '').startsWith(name))

/** Presses and types as a person would, then says the frame is ready (`data-pressed`). */
async function play(frame: PageFrame): Promise<void> {
  for (const name of frame.press ?? []) {
    await drawn()
    const control = named(name)
    if (control === undefined) {
      document.documentElement.dataset['unpressed'] = name
      return
    }
    if (control instanceof HTMLInputElement) control.focus()
    else control.click()
  }
  await drawn()
  const field = document.activeElement
  if (
    frame.typed !== undefined &&
    (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
  ) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(
      field,
      frame.typed,
    )
    field.dispatchEvent(new Event('input', { bubbles: true }))
    if (frame.enter === true)
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  }
  await drawn()
  document.documentElement.dataset['pressed'] = ''
}

export function drawPage(root: HTMLElement, name: string): void {
  root.className = 'catalog-frame catalog-web'
  const frame = STATES[name] ?? { state: loaded }
  const store = createPageStore({
    post: () => undefined,
    saved: null,
    save: () => undefined,
  })
  const pages = frame.state === null ? null : standIn({ ...frame, state: frame.state })
  // Under 40rem the page is a phone's: its name is the sheet's head, its bar at the foot.
  const phone = matchMedia('(max-width: 39.99rem)').matches
  // The frame's page stays worked in for as long as it is shown.
  if (frame.working === true) pageWorkBegins('p1')
  createRoot(root).render(
    <HostProvider value={store.host}>
      <WebPagesContext.Provider value={pages}>
        {phone ? (
          <SheetHeadRow
            title=""
            head={{ name: <PageHead id="p1" url={AT} /> }}
            close={() => undefined}
          />
        ) : null}
        <div className="catalog-web-doc">
          <WebDoc id="p1" url={AT} />
        </div>
      </WebPagesContext.Provider>
    </HostProvider>,
  )
  void play(frame)
}

export const PAGE_STATES: readonly string[] = Object.keys(STATES)
