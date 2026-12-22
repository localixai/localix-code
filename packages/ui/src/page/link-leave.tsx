/**
 * Every link that leaves an app around the page goes through here, one rule for all of them: an
 * address the person has not seen yet (a link in the chat, in a file, a page chip) is asked about
 * every time, by the ui's one menu at the link: the address as a small line over the rows, the
 * copy glyph at its end (a long one scrolls sideways), then where it goes. Where the window shows
 * web pages of its own (`web/in-app.ts`), a web address opens in Localix Code, as a page tab of the
 * work session in front, or in the browser; a mail link, or a window with no pages, has one way,
 * Open. Return takes the first row, Escape or a press outside gives up. Under a finger the menu is
 * the ui's one bottom sheet. Where the person already chose (`data-lx-asked`), the link opens
 * outside at once. Outside is the system's own app for it, never the page's WebView: there a middle
 * press asks as a click does, and the shell refuses any navigation away from the app's page
 * (`src-tauri/src/stays.rs`). In a browser a click asks the same, outside being a new tab, and a
 * middle press stays the browser's own. A host that watches no links (an extension's page) has no
 * menu: a chip's address opens a tab there (`askAboutLink`).
 */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { CopyCommand } from '../controls/copy-command.tsx'
import { Menu } from '../controls/menu.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { outsideLink, tappedLink } from '../lib/outside-link.ts'
import { useCoarse } from '../lib/screen.ts'
import { openInside } from '../web/in-app.ts'
import { webAddress } from '../web/page-address.ts'

export interface LinkActions {
  /** Opens the address in the system's own app for it. */
  readonly open: (url: string) => Promise<void>
  readonly copy: (text: string) => Promise<void>
  readonly log: (text: string) => void
  /** Whether the view opens tabs of its own (a browser): a middle press on a link is then its own;
   *  where there are none (the app's window) it asks as a click does. */
  readonly tabs: boolean
}

/** Runs one of the actions on `url`, its failure said to the log. */
const run = (
  actions: LinkActions,
  what: string,
  job: (url: string) => Promise<void>,
  url: string,
) => job(url).catch((error: unknown) => actions.log(`${what} ${url} failed: ${String(error)}`))

/** A box in the window, as `getBoundingClientRect` gives it. */
export interface LinkBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** The address asked about, where the menu stands (the link's box), and the way inside, if any. */
export interface Asked {
  readonly url: string
  readonly at: LinkBox
  readonly inside: ((url: string) => void) | null
  readonly ask: MenuAsk
}

/** The ask, where it can be made: the layer drawn, else none (a host that watches no links). */
let ask: ((url: string, at: Element | LinkBox | null) => void) | null = null
/** What was last pressed, a chip's address being asked about where it was pressed. */
let pressed: WeakRef<Element> | null = null

/** The address a chip, terminal or chat gives, asked about as a tapped link is; with no layer to
 *  ask, a new tab. */
export function askAboutLink(url: string, at?: Element | LinkBox | null): void {
  const safe = outsideLink(url)
  if (safe === null) return
  if (ask !== null) {
    const last = pressed?.deref() ?? null
    const anchor = at !== undefined ? at : last?.isConnected === true ? last : null
    ask(safe, anchor)
  } else void globalThis.open?.(safe, '_blank', 'noopener,noreferrer')
}

/** The rows: in Localix Code first where it can be, then the browser, and Share on touch web. */
const linkEntries = (inside: boolean, canShare: boolean): readonly ListEntry[] => [
  ...(inside
    ? [
        { id: 'inside', label: 'Open in Localix Code' },
        { id: 'outside', label: 'Open in Browser' },
      ]
    : [{ id: 'outside', label: 'Open' }]),
  ...(canShare ? [{ id: 'share', label: 'Share…' }] : []),
]

/** The box the menu stands by: a direct box, the line of the link the press was on (a link may
 *  wrap), the pressed element's, or the window's top middle with none. */
function boxOf(
  at: Element | LinkBox | null,
  point?: { readonly x: number; readonly y: number },
): LinkBox {
  if (at === null) {
    const { innerWidth: wide, innerHeight: high } = document.defaultView ?? globalThis
    return { left: wide / 2, top: high / 4, width: 0, height: 0 }
  }
  if (!(at instanceof Element)) return at
  const lines = [...at.getClientRects()]
  const hit = point ? lines.find((box) => point.y >= box.top && point.y <= box.bottom) : undefined
  return hit ?? at.getBoundingClientRect()
}

/** The menu at the link: an anchor laid over the link's box, the menu's rows, the address on top. */
export function LinkMenu(props: {
  readonly asked: Asked
  readonly pick: (id: string) => void
  readonly copy: (text: string) => void
}) {
  const { at, url } = props.asked
  const coarse = useCoarse()
  const canShare =
    coarse && typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  return (
    <div
      className="lx-link-anchor"
      style={{ left: at.left, top: at.top, width: at.width, height: at.height }}
    >
      <Menu
        label="Open Link"
        entries={linkEntries(props.asked.inside !== null, canShare)}
        pick={(entry) => props.pick(entry.id)}
        openAsk={props.asked.ask}
        fixed
        head={<CopyCommand look="line" command={url} label="Copy Link" copy={props.copy} />}
        trigger={(trigger) => (
          <button type="button" tabIndex={-1} aria-hidden="true" {...trigger} />
        )}
      />
    </div>
  )
}

function LinkLayer({ actions }: { readonly actions: LinkActions }) {
  const [asked, setAsked] = useState<Asked | null>(null)
  useEffect(() => {
    const show = (url: string, at: LinkBox) => {
      const inside = webAddress(url) ? openInside() : null
      setAsked({ url, at, inside, ask: { asked: () => undefined } })
    }
    ask = (url, at) => show(url, boxOf(at))
    const onPress = (event: PointerEvent) => {
      pressed = event.target instanceof Element ? new WeakRef(event.target) : null
    }
    const onClick = (event: MouseEvent): void => {
      const link = tappedLink(event.target)
      if (link === null) return
      // The WebView never loads the page over the chat.
      event.preventDefault()
      if (link.asked) {
        // The click goes on to the link's own handler (the agent hears the person's yes).
        void run(actions, 'opening', actions.open, link.url)
        return
      }
      event.stopPropagation()
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      show(link.url, boxOf(anchor, { x: event.clientX, y: event.clientY }))
    }
    document.addEventListener('pointerdown', onPress, true)
    // The middle button's press comes as an event of its own, as the right one's does, whose menu
    // is the system's.
    const onMiddle = (event: MouseEvent): void => {
      if (event.button === 1) onClick(event)
    }
    document.addEventListener('click', onClick, true)
    if (!actions.tabs) document.addEventListener('auxclick', onMiddle, true)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('auxclick', onMiddle, true)
      pressed = null
      ask = null
    }
  }, [actions])
  if (asked === null) return null
  const pick = (id: string) => {
    if (id === 'inside' && asked.inside !== null) asked.inside(asked.url)
    else if (
      id === 'share' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function'
    )
      void navigator.share({ url: asked.url }).catch(() => undefined)
    else void run(actions, 'opening', actions.open, asked.url)
  }
  const copy = (text: string) => void run(actions, 'copying', actions.copy, text)
  return <LinkMenu asked={asked} pick={pick} copy={copy} />
}

/** Catches the page's web and mail links from now on, each asked about before it leaves. */
export function watchLinks(actions: LinkActions): void {
  const element = document.body.appendChild(document.createElement('div'))
  createRoot(element).render(<LinkLayer actions={actions} />)
}
