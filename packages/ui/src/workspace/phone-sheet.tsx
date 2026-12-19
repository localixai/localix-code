/**
 * A document on a phone, in the ui's one bottom sheet (`controls/drawer.tsx`) over the chat, and
 * over the drawer when it was opened from there: a file, a diff or a terminal opens tall and a
 * swipe up takes it to the whole screen. The app's pages (Settings, Machines) are not sheets: they
 * are the side's layer, whose page takes the screen as the drawer shuts (`side-fold.ts`). A
 * document's sheet has a head that names it with its glyph, a diff's steps beside the name
 * ("‹ 2 of 4 ›", a split's panes the same) or a file's own actions (`file-actions.tsx`: Save while
 * it holds typed text, a drawn file's turn to its text), and Close. A swipe down (once the text under the
 * finger is scrolled to its top), a tap above the sheet, Close and Back shut it; a terminal's
 * screen keeps every drag for its own history and keys, so its sheet moves by its head alone. The document is drawn as a pane draws it, in a pane
 * of its own (`SHEET_PANE`), so a terminal is sized to the sheet; the last one stays in the sheet
 * as it slides away.
 */
import { useRef } from 'react'

import { Drawer } from '../controls/drawer.tsx'
import { FileActions } from '../editor/file-actions.tsx'
import { Icon } from '../icons/icon.tsx'
import type { PageStore } from '../page/store.ts'
import type { Front, Work } from './front.ts'
import { labelOf, TabGlyph } from './doc-tab.tsx'
import { byKind, fileOf } from './docs.ts'
import type { Doc } from './docs.ts'
import { PaneBody } from './pane-body.tsx'
import type { DiffSteps, PhonePage } from './phone-work.ts'
import type { WorkspaceReaders } from './readers.ts'
import { usePageSnapshot } from './snapshot.ts'
import { useTabNames } from './tab-names.ts'

/** The pane a document in the sheet is drawn in, apart from the centre's own. */
const SHEET_PANE = 'phone-sheet'

/** A document's heights, as shares of the screen: all but a sliver over it, so its corners show it
 *  is a sheet and a swipe down shuts it; then the whole of it. */
const DOC_STOPS: readonly number[] = [0.98, 1]
/** A page of the app's: half the screen, then the whole of it, as the phone's panels. */
const PAGE_STOPS: readonly number[] = [0.55, 1]

/** What a document's sheet is: a page of the app, a terminal or a web page (which keep their
 * drags), or text. */
const kindOf = (doc: Doc): 'page' | 'terminal' | 'text' =>
  byKind<'page' | 'terminal' | 'text'>(doc, {
    file: () => 'text',
    diff: () => 'text',
    terminal: () => 'terminal',
    compare: () => 'text',
    image: () => 'text',
    board: () => 'page',
    page: () => 'terminal',
  })

/** ‹ 2 of 4 ›: the previous and the next changed file's diff (or a split's pane), in its place. */
function Steps({ steps }: { readonly steps: DiffSteps }) {
  return (
    <>
      <button
        type="button"
        className="lx-line-button"
        aria-label={`Previous ${steps.what ?? 'Change'}`}
        onClick={() => steps.step(-1)}
      >
        <Icon name="chevron-right" size={16} className="lx-line-flip" />
      </button>
      <span className="lx-line-count" aria-live="polite">{`${steps.at} of ${steps.total}`}</span>
      <button
        type="button"
        className="lx-line-button"
        aria-label={`Next ${steps.what ?? 'Change'}`}
        onClick={() => steps.step(1)}
      >
        <Icon name="chevron-right" size={16} />
      </button>
    </>
  )
}

export interface PhoneSheetProps {
  /** The document in front of the chat; null while the chat is. */
  readonly page: PhonePage | null
  readonly store: PageStore
  readonly readers: WorkspaceReaders
  readonly changed: unknown
  /** Offers Download in the sheet's header when viewing files on a remote computer. */
  readonly canDownload?: boolean | undefined
}

function noClose(): void {}

export function PhoneSheet(props: PhoneSheetProps) {
  const { page, store, readers, changed } = props
  const programs = useTabNames(usePageSnapshot(store).view.terminals.list)
  // The last document stays in the sheet while it slides away.
  const last = useRef<PhonePage | null>(null)
  if (page !== null) last.current = page
  const shown = page ?? last.current
  if (shown === null) return null
  const { doc, steps } = shown
  const kind = kindOf(doc)
  const file = fileOf(doc)
  const tools =
    steps !== null ? (
      <Steps steps={steps} />
    ) : file === null ? null : (
      <FileActions files={readers.files} path={file} canDownload={props.canDownload} />
    )
  return (
    <Drawer
      open={page !== null}
      close={page?.back ?? noClose}
      title={labelOf(doc, programs)}
      className="lx-phone-sheet"
      stops={kind === 'page' ? PAGE_STOPS : DOC_STOPS}
      // A page of the app names itself at its top, as the phone's panels do: no head says it twice.
      {...(kind === 'page'
        ? {}
        : {
            head: {
              lead: <TabGlyph doc={doc} />,
              tools,
            },
          })}
    >
      <div
        className="lx-phone-sheet-body"
        data-kind={kind}
        data-vaul-no-drag={kind === 'terminal' ? '' : undefined}
      >
        <PaneBody {...{ doc, store, readers, changed }} pane={SHEET_PANE} />
      </div>
    </Drawer>
  )
}

/**
 * What the panes are given: on a phone the chat stays behind the sheet a document rises in, so
 * the panes draw no document of their own and the sheet is its one place.
 */
export function behindSheet(phone: boolean, work: Work, front: Front) {
  if (!phone) return { work, front }
  return {
    work: { ...work, docs: { ...work.docs, front: null } },
    front: { ...front, chatFront: true },
  }
}
