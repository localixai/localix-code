/**
 * What stands in a web page's place when it did not come: why, in one sentence, the address it was
 * for, and what to press. A page is tried again or opened in the person's own browser; a file, which
 * pages here do not keep, goes to the browser. An address of this device itself (`localhost`) opened
 * beside a computer that is elsewhere says so, unless it was opened through that computer (`on`):
 * the server the agent started is there. A
 * file that a page shown led to is a row over it (`FileOffered`), as nothing can be drawn on a page.
 */
import { Button, IconButton, LinkButton } from '../controls/button.tsx'
import { FAR_WAYS } from '../machines/machine-list.ts'
import { useSlots } from '../slots.tsx'
import { onThisDevice } from './page-address.ts'
import type { FileOffer, PageState } from './web-pages.ts'

/** A file the page shown led to, in a row over it: taken by the person's own browser, or let go. */
export function FileOffered(props: { readonly offer: FileOffer; readonly close: () => void }) {
  const { url, name } = props.offer
  return (
    <div className="lx-web-said" role="status">
      <span className="lx-web-offered">{name || 'This link is a file'}</span>
      <LinkButton href={url} asked>
        Open in Browser
      </LinkButton>
      <IconButton icon="cross" label="Hide" onClick={props.close} />
    </div>
  )
}

/** The computer the window is on, by its name, where it is another one than this device. */
function useFarComputer(): string | null {
  const machines = useSlots().machines
  const now = machines?.list.find((each) => each.id === machines.current)
  return now !== undefined && FAR_WAYS[now.way] ? now.name : null
}

export function PageFailed(props: {
  readonly state: PageState
  readonly said: string
  readonly again: () => void
}) {
  const { state, said, again } = props
  const far = useFarComputer()
  const file = state.file !== undefined
  return (
    <div className="lx-web-failed">
      <p className="lx-connection-title" role="alert">
        {file ? state.file || 'This address is a file' : said}
      </p>
      {file ? <p className="lx-connection-detail">Your browser can download this file.</p> : null}
      <p className="lx-connection-detail lx-web-failed-at">{state.url}</p>
      {far !== null && state.on === undefined && onThisDevice(state.url) ? (
        <p className="lx-connection-detail">
          {`This address is this device’s own. A server on ${far} is opened there.`}
        </p>
      ) : null}
      <div className="lx-connection-actions">
        {file ? null : <Button onClick={again}>Try Again</Button>}
        <LinkButton href={state.url} look={file ? 'ink' : 'quiet'} asked>
          Open in Browser
        </LinkButton>
      </div>
    </div>
  )
}
