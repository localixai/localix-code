/**
 * Every link that leaves an app around the page goes through here, one rule for all of them: an
 * address the person has not seen yet (a link in the chat, in a file) is asked about first: the
 * address in full, Open, Copy Link. Under a finger that is the ui's one bottom sheet, as the
 * phone's others are (a swipe down, a tap above it or Back cancels); with a mouse, the window's
 * one dialog with its Cancel. Where the person already chose (`data-lx-asked`), the link opens at
 * once. Open is the phone's own app for it (the browser, mail), never the page's WebView. A
 * browser has no need of it: its links open tabs.
 */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { Drawer } from '../controls/drawer.tsx'
import { tappedLink } from '../lib/outside-link.ts'
import { useCoarse } from '../lib/screen.ts'

export interface LinkActions {
  /** Opens the address in the phone's own app for it. */
  readonly open: (url: string) => Promise<void>
  readonly copy: (text: string) => Promise<void>
  readonly log: (text: string) => void
}

/** Runs one of the actions on `url`, its failure said to the log. */
const run = (
  actions: LinkActions,
  what: string,
  job: (url: string) => Promise<void>,
  url: string,
) => job(url).catch((error: unknown) => actions.log(`${what} ${url} failed: ${String(error)}`))

const TITLE = 'Open This Link?'

/** The sheet's ask under a finger: the address in full, Open and Copy Link, a finger's width. */
function LinkSheet(props: {
  readonly url: string | null
  readonly shown: string
  readonly close: () => void
  readonly open: () => void
  readonly copy: () => void
}) {
  return (
    <Drawer open={props.url !== null} close={props.close} title={TITLE} head={{}} fit>
      <div className="lx-link-sheet">
        <p className="lx-link-url">{props.shown}</p>
        <Button look="ink" block onClick={props.open}>
          Open
        </Button>
        <Button look="quiet" block onClick={props.copy}>
          Copy Link
        </Button>
      </div>
    </Drawer>
  )
}

function LinkLayer({ actions }: { readonly actions: LinkActions }) {
  const [url, setUrl] = useState<string | null>(null)
  // The last address stays in the sheet while it slides away.
  const [shown, setShown] = useState('')
  const finger = useCoarse()
  useEffect(() => {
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
      setShown(link.url)
      setUrl(link.url)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [actions])
  const close = () => setUrl(null)
  const then = (what: string, job: (url: string) => Promise<void>) => () => {
    close()
    if (url !== null) void run(actions, what, job, url)
  }
  if (finger)
    return (
      <LinkSheet
        url={url}
        shown={shown}
        close={close}
        open={then('opening', actions.open)}
        copy={then('copying', actions.copy)}
      />
    )
  return (
    <Dialog
      open={url !== null}
      tone="neutral"
      icon="open"
      title={TITLE}
      detail={url ?? ''}
      yes="Open"
      body={
        <Button look="quiet" onClick={then('copying', actions.copy)}>
          Copy Link
        </Button>
      }
      onYes={then('opening', actions.open)}
      onClose={close}
    />
  )
}

/** Catches the page's web and mail links from now on, each asked about before it leaves. */
export function watchLinks(actions: LinkActions): void {
  const element = document.body.appendChild(document.createElement('div'))
  createRoot(element).render(<LinkLayer actions={actions} />)
}
