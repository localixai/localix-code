/**
 * The workspace's side on a phone: the drawer as glass across the whole screen, as the phone's
 * app has it (`styles/drawer.css`). At its top, where the person is: its host's places as one
 * line of the window bar's own steps (the machine / the project, `crumbs-face.ts`), each opening
 * its menu as a sheet; under them the pages, swiped or tapped: Sessions, Files, Git and
 * Terminals; past the last page a swipe closes it. At its foot, floating, New Work
 * Session (its pencil alone) and a capsule of Search, Settings and the account's picture
 * (its menu a sheet, where the host has no place of its own for it); Search turns the foot into a field that narrows
 * the chats. A swipe to the right across the chat pulls it out under the finger, one to one, and
 * a swipe back pushes it away (`lib/drawer-pull.ts`); Back, Escape, going to a chat from it and
 * opening one of the app's pages (Settings, Machines: `side-fold.ts`) close it, while a file, a
 * change or a terminal rises over it in a sheet and leaves it as it was beneath (`phone-sheet.tsx`); and a row dragged to the screen's right edge steps it away for the chat under it
 * (`drag/drag-away.ts`). It is the workspace's side (`.lx-work-side`), so Files and Git read as they do beside the
 * panes.
 */
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { DrawerFoot } from '../drawer/drawer-parts.tsx'
import type { DrawerPage } from '../drawer/drawer-pages.tsx'
import { DrawerPages } from '../drawer/drawer-pages.tsx'
import { AccountButton } from '../home/account-foot.tsx'
import { Icon } from '../icons/icon.tsx'
import { usePageSnapshot } from './snapshot.ts'
import { useDragAway } from '../drag/drag-away.ts'
import { useDrawerPull } from '../lib/drawer-pull.ts'
import { CrumbsInRows } from './crumbs-face.ts'
import { NEW_WORK_SESSION } from './keys.ts'
import { DrawerChats, DrawerTerminals } from './phone-drawer-lists.tsx'
import type { SideProps, SideView } from './side.tsx'
import { SidePages, shownView, sideViews } from './side.tsx'

export interface PhoneDrawerProps extends Omit<SideProps, 'fold' | 'sessionSearch'> {
  readonly open: boolean
  readonly set: (open: boolean) => void
  /** The host's places, drawn as the drawer's large rows. */
  readonly places: ReactNode
  readonly terminals: {
    readonly open: (id: string) => void
    readonly add: () => void
  }
  readonly settings: () => void
}

const glyph = (name: 'search' | 'cross' | 'gear') => <Icon name={name} size={20} />

/** The drawer's pages: the side's views, then the terminals. */
function pagesOf(
  props: PhoneDrawerProps,
  offered: readonly SideView[],
  close: () => void,
): readonly DrawerPage[] {
  const side = SidePages(props)
  return [
    { id: 'sessions', label: 'Sessions', body: <DrawerChats {...props} close={close} query="" /> },
    ...(offered.includes('files') ? [{ id: 'files', label: 'Files', body: side.files }] : []),
    ...(offered.includes('git') ? [{ id: 'git', label: 'Git', body: side.git }] : []),
    {
      id: 'terminals',
      label: 'Terminals',
      body: <DrawerTerminals store={props.store} terminals={props.terminals} />,
    },
  ]
}

/** Shut, the drawer keeps out of the keyboard's and the reader's way; open, it takes the focus. */
function useDrawerFocus(open: boolean) {
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) sheet.current?.focus({ preventScroll: true })
  }, [open])
  return sheet
}

export function PhoneDrawer(props: PhoneDrawerProps) {
  const { open, set } = props
  const [query, setQuery] = useState<string | null>(null)
  const sheet = useDrawerFocus(open)
  const { account, projects } = usePageSnapshot(props.store).view
  const close = () => set(false)
  useDrawerPull({
    open,
    show: () => set(true),
    settle: set,
    parts: () => ({ sheet: sheet.current, scrim: null }),
    kept: true,
  })
  // A row dragged to the right edge carries on into the chat under the drawer.
  useDragAway(open, close)
  useEffect(() => {
    if (!open) setQuery(null)
  }, [open])
  const go = (then: () => void) => () => {
    close()
    then()
  }
  const offered = sideViews(props.folder, projects)
  const pages = pagesOf(props, offered, close)
  const chosen = pages.findIndex((page) => page.id === shownView(props.view, offered))
  return (
    <div
      ref={sheet}
      role="dialog"
      aria-modal="true"
      aria-label="Project"
      tabIndex={-1}
      inert={!open}
      data-open={open || undefined}
      className="lx-nav-drawer lx-nav-glass lx-work-side"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) close()
      }}
    >
      <div className="lx-nav-body">
        {query === null ? (
          <>
            <div className="lx-nav-places">
              <CrumbsInRows.Provider value>{props.places}</CrumbsInRows.Provider>
            </div>
            <DrawerPages
              pages={pages}
              chosen={chosen}
              choose={(index) => {
                const view = offered.find((each) => each === pages[index]?.id)
                if (view !== undefined) props.setView(view)
              }}
            />
          </>
        ) : (
          <div className="lx-nav-page">
            <DrawerChats {...props} close={close} query={query} />
          </div>
        )}
        <DrawerFoot
          query={query}
          setQuery={setQuery}
          start={{
            label: NEW_WORK_SESSION,
            glyph: <Icon name="edit" size={18} />,
            run: go(props.newSession),
          }}
          glyphs={{ search: glyph('search'), stop: glyph('cross') }}
          searchLabel="Search Sessions"
          actions={[{ label: 'Settings', glyph: glyph('gear'), run: props.settings }]}
          end={props.account ? <AccountButton account={account} place="rail" /> : null}
        />
      </div>
    </div>
  )
}
