/**
 * Every link that leaves the app goes through here, one rule for all of them: an address the
 * person has not seen yet (a link in the chat, in a file) is asked about first, in a sheet from
 * the bottom like the app's others: the address in full, Open, Copy link; a swipe down cancels.
 * Where the person already chose (a labelled button such as Buy Us a Coffee, Open in the agent's
 * own question, marked `data-lx-asked`), the link opens at once. Open is the phone's own app for
 * it (the browser, mail), never the chat's WebView. A path the chat linked is left to the chat.
 */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'

/** Schemes opened outside the app; any other link stays the chat's. */
const OUTSIDE = new Set(['http:', 'https:', 'mailto:'])

/** The address of a web or mail link, or null for anything else (a path, an anchor, a script). */
export function outsideLink(href: string | null): string | null {
  if (href === null || href === '') return null
  try {
    return OUTSIDE.has(new URL(href).protocol) ? href : null
  } catch {
    return null
  }
}

/** The web or mail link a tap landed in, and whether the person was already asked about it. */
function tapped(
  target: EventTarget | null,
): { readonly url: string; readonly asked: boolean } | null {
  const element = target instanceof Element ? target.closest('a[href]') : null
  const url = element === null ? null : outsideLink(element.getAttribute('href'))
  return url === null || element === null
    ? null
    : { url, asked: element.hasAttribute('data-lx-asked') }
}

export interface LinkActions {
  /** Opens the address in the phone's own app for it. */
  readonly open: (url: string) => Promise<void>
  readonly copy: (text: string) => Promise<void>
  readonly log: (text: string) => void
}

/** The phone's actions, set once by `watchLinks`. */
let actions: LinkActions | null = null

/** Opens an address outside the app at once, for a link the person already chose. */
export function openLink(url: string): void {
  if (actions === null) return
  const log = actions.log
  actions.open(url).catch((error: unknown) => log(`opening ${url} failed: ${String(error)}`))
}

interface SheetProps {
  readonly url: string
  readonly actions: LinkActions
  readonly close: () => void
}

function LinkSheet({ url, actions: act, close }: SheetProps) {
  const run = (what: string, job: (url: string) => Promise<void>) => () => {
    close()
    job(url).catch((error: unknown) => act.log(`${what} ${url} failed: ${String(error)}`))
  }
  return (
    <div className="flex flex-col gap-3 px-4 pt-1 pb-6">
      <p className="phone-link-url">{url}</p>
      <button type="button" className="phone-primary" onClick={run('opening', act.open)}>
        Open
      </button>
      <button
        type="button"
        className="phone-primary phone-secondary"
        onClick={run('copying', act.copy)}
      >
        Copy link
      </button>
    </div>
  )
}

function LinkLayer({ actions: act }: { readonly actions: LinkActions }) {
  const [url, setUrl] = useState<string | null>(null)
  // The last address stays in the sheet while it slides away.
  const [shown, setShown] = useState('')
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const link = tapped(event.target)
      if (link === null) return
      // The WebView never loads the page over the chat.
      event.preventDefault()
      if (link.asked) {
        // The click goes on to the link's own handler (the agent hears the person's yes).
        openLink(link.url)
        return
      }
      event.stopPropagation()
      setShown(link.url)
      setUrl(link.url)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
  const close = () => setUrl(null)
  return (
    <MobileDrawer
      open={url !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title="Open this link?"
      height="auto"
    >
      <LinkSheet url={shown} actions={act} close={close} />
    </MobileDrawer>
  )
}

/** Catches the page's web and mail links from now on, each asked about before it leaves the app. */
export function watchLinks(given: LinkActions): void {
  actions = given
  const element = document.body.appendChild(document.createElement('div'))
  createRoot(element).render(<LinkLayer actions={given} />)
}
