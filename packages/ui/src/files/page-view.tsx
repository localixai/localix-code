/**
 * An HTML file drawn as a browser shows the page, so a page an agent made (a mock, a report) is
 * read as itself, in the phone's sheet and in a tab alike. It is drawn from its own text in a
 * frame with an empty sandbox: none of its scripts run, nothing it holds submits, opens a window
 * or navigates the app, and its origin is no one's, so it reaches nothing of the page around it.
 * The app's Content-Security-Policy still holds inside it (only inline styles, pictures from
 * `https:` and `data:`); what the file names beside it on the disk (a stylesheet, a picture) is
 * not read. A link pressed in it would load its address in the frame, which that policy refuses
 * (the page went blank): every link opens a window instead (`framed`), which the sandbox does not
 * allow, so a press leaves the page in place. Its text is a turn away (`file-view.ts`).
 */
import { extensionOf } from './file-types.ts'

const PAGES = new Set(['html', 'htm'])

/** Whether `path` is an HTML page: drawn first, its text a second way. */
export const isPage = (path: string): boolean => PAGES.has(extensionOf(path))

const DOCTYPE = /^\s*<!doctype[^>]*>/i
const LINKS_AWAY = '<base target="_blank">'

/** `text` with its links aimed out of the frame, set after its doctype so the page keeps the
 * mode it asked for; a page's own `<base>` comes later and the first one counts. */
export function framed(text: string): string {
  const doctype = DOCTYPE.exec(text)?.[0] ?? ''
  return doctype + LINKS_AWAY + text.slice(doctype.length)
}

/** The page `text` drawn in a frame that may run nothing; `path` names it for assistive tools. */
export function PageView(props: { readonly path: string; readonly text: string }) {
  const name = props.path.split('/').pop() ?? props.path
  return (
    <iframe
      className="lx-file-page"
      title={name}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={framed(props.text)}
    />
  )
}
