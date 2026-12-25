/**
 * The workspace's side on a phone: the drawer across the whole screen, opaque, as the phone's
 * app has it (`styles/drawer.css`). At its top, one line: where the person is, its host's places
 * as one switch (the project as the drawer's title over its machine, `place-rows.tsx`) opening a
 * sheet of projects and machines, and at the line's end the shown page's own acts
 * (`drawer-acts.ts`); under them the pages, swiped or tapped: Chats, Files, Git, the computer's
 * Devices and Tabs, the chat's open web pages and terminals; past the last page a swipe closes it. At its foot, floating, New Chat (its pencil
 * and its name, the drawer's one primary action) and a capsule of Search, Settings and the
 * account's picture
 * (its menu a sheet, where the host has no place of its own for it); Search turns the foot into a field that narrows
 * the chats. It lies under the chat: a swipe to the right across the chat slides the chat aside
 * under the finger, one to one, the drawer coming in beneath it, and a swipe back slides the chat
 * over it again (`lib/drawer-pull.ts`), a trackpad's as a finger's; Back, Escape, going to a chat from it and
 * opening one of the app's pages (Settings, Machines: `side-fold.ts`) close it, while a file, a
 * change or a terminal rises over it in a sheet and leaves it as it was beneath (`phone-sheet.tsx`); and a row dragged to the screen's right edge steps it away for the chat under it
 * (`drag/drag-away.ts`). It is the workspace's side (`.lx-work-side`), so Files and Git read as they do beside the
 * panes.
 */
import type { KeyboardEvent, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { DevicesPanel } from '../device/devices-panel.tsx'
import type { DevicesPort } from '../device/devices-port.ts'
import { useDevicesPort } from '../device/devices-port.ts'
import { DrawerActs } from '../drawer/drawer-acts.ts'
import { DrawerFoot } from '../drawer/drawer-parts.tsx'
import type { DrawerPage } from '../drawer/drawer-pages.tsx'
import { DrawerPages } from '../drawer/drawer-pages.tsx'
import { AccountButton } from '../home/account-foot.tsx'
import { Icon } from '../icons/icon.tsx'
import { usePageSelector } from './snapshot.ts'
import { useDragAway } from '../drag/drag-away.ts'
import { pushedBy } from '../lib/drawer-lean.ts'
import { focusLost, giveBack } from '../lib/caret.ts'
import { useDrawerPull } from '../lib/drawer-pull.ts'
import type { DocsStore } from './docs-store.ts'
import { CloseDrawer } from './crumbs-face.ts'
import { afterBack } from './phone-back.ts'
import { DrawerChats, DrawerTabList } from './phone-drawer-lists.tsx'
import type { DrawerTabs } from './phone-work.ts'
import type { SideProps } from './side.tsx'
import type { SideView } from './side-views.ts'
import { SidePages } from './side.tsx'
import { shownView, sideViews } from './side-views.ts'

export interface PhoneDrawerProps extends Omit<SideProps, 'fold' | 'sessionSearch'> {
  readonly open: boolean
  readonly set: (open: boolean) => void
  /** The window's per-session documents, used to scope terminals to the active session. */
  readonly docs: DocsStore
  /** The host's places, drawn as the drawer's switcher. */
  readonly places: ReactNode
  readonly terminals: {
    readonly open: (id: string) => void
    readonly add: () => void
  }
  /** Brings the web page `id` in front, in its sheet. */
  readonly openPage: (id: string) => void
  /** Its page of the chat's tabs, come to from a page's own bar too. */
  readonly tabs: DrawerTabs
  readonly settings: () => void
}

const glyph = (name: 'search' | 'cross' | 'gear') => <Icon name={name} size={20} />
const FOOT_GLYPHS = { search: glyph('search'), stop: glyph('cross') }
const NEW_GLYPH = <Icon name="edit" size={18} />
const GEAR_GLYPH = glyph('gear')

/** The drawer's own page beside the side's views: the chat's open tabs. */
const TABS = 'tabs'

/** The drawer's pages: the side's views, then the tabs. */
function pagesOf(
  props: PhoneDrawerProps,
  offered: readonly SideView[],
  close: () => void,
  port: DevicesPort | null,
): readonly DrawerPage[] {
  const side = SidePages(props)
  return [
    { id: 'sessions', label: 'Sessions', body: <DrawerChats {...props} close={close} query="" /> },
    ...(offered.includes('files') ? [{ id: 'files', label: 'Files', body: side.files }] : []),
    ...(offered.includes('git') ? [{ id: 'git', label: 'Git', body: side.git }] : []),
    ...(port === null
      ? []
      : [
          {
            id: 'devices',
            label: 'Devices',
            body: <DevicesPanel port={port} front={null} ways={props.devices} />,
          },
        ]),
    {
      id: TABS,
      label: 'Tabs',
      body: (
        <DrawerTabList
          store={props.store}
          docs={props.docs}
          terminals={props.terminals}
          openPage={props.openPage}
          openDevice={props.devices.open}
        />
      ),
    },
  ]
}

/** Under a window's own buttons the drawer's top still moves the window (docs/ui.md, "The frame"). */
const STRIP = <div data-window-drag="" aria-hidden="true" />

/** Escape pressed in the drawer itself: a sheet opened from it is its child in React, not in the
 *  page, and keeps its own. */
const escapes = (event: KeyboardEvent<HTMLElement>): boolean =>
  event.key === 'Escape' &&
  !event.defaultPrevented &&
  event.target instanceof Node &&
  event.currentTarget.contains(event.target)

/** Shut, the drawer keeps out of the keyboard's and the reader's way; open, it takes the focus,
 *  and as it shuts gives it back, unless what was picked in it has moved it already. */
function useDrawerFocus(open: boolean) {
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = sheet.current
    if (!open || node === null) return undefined
    const before = document.activeElement
    node.focus({ preventScroll: true })
    return () => {
      if (focusLost() || node.contains(document.activeElement)) giveBack(before)
    }
  }, [open])
  return sheet
}

/** The top line: where the person is, and at its end the shown page's acts. */
function DrawerHead(props: {
  readonly places: ReactNode
  readonly close: () => void
  readonly acts: (node: HTMLElement | null) => void
}) {
  return (
    <div className="lx-nav-head">
      <div className="lx-nav-places">
        <CloseDrawer.Provider value={props.close}>{props.places}</CloseDrawer.Provider>
      </div>
      <div ref={props.acts} className="lx-nav-acts" />
    </div>
  )
}

export function PhoneDrawer(props: PhoneDrawerProps) {
  const { open, set } = props
  const [query, setQuery] = useState<string | null>(null)
  // The end of the top line, where the shown page puts its acts (`drawer-acts.ts`).
  const [acts, setActs] = useState<HTMLElement | null>(null)
  const sheet = useDrawerFocus(open)
  // Only what the drawer itself draws: a word streamed into a chat does not draw it again.
  const { account, projects } = usePageSelector(props.store, (snap) => ({
    account: snap.view.account,
    projects: snap.view.projects,
  }))
  const close = () => set(false)
  useDrawerPull({
    open,
    show: () => set(true),
    settle: set,
    parts: () => ({ sheet: sheet.current, pushed: pushedBy(sheet.current) }),
    kept: true,
  })
  // A row dragged to the right edge carries on into the chat under the drawer.
  useDragAway(open, close)
  useEffect(() => {
    if (open) return
    setQuery(null)
  }, [open])
  const leave = (run: () => void) => {
    close()
    afterBack(run)
  }
  const port = useDevicesPort()
  const offered = sideViews(props.folder, projects, port !== null)
  const pages = pagesOf(props, offered, close, port)
  const at = props.tabs.shown ? TABS : shownView(props.view, offered)
  const chosen = pages.findIndex((page) => page.id === at)
  const start = { label: 'New Session', glyph: NEW_GLYPH, run: () => leave(props.newSession) }
  const settings = [{ label: 'Settings', glyph: GEAR_GLYPH, run: () => leave(props.settings) }]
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
      onKeyDown={(event) => (escapes(event) ? close() : undefined)}
    >
      {STRIP}
      <DrawerActs.Provider value={{ node: acts, page: pages[chosen]?.id ?? '' }}>
        <div className="lx-nav-body">
          {query === null ? (
            <>
              <DrawerHead places={props.places} close={close} acts={setActs} />
              <DrawerPages
                pages={pages}
                chosen={chosen}
                choose={(index) => {
                  const view = offered.find((each) => each === pages[index]?.id)
                  if (view !== undefined) props.setView(view)
                  props.tabs.set(pages[index]?.id === TABS)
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
            start={start}
            glyphs={FOOT_GLYPHS}
            searchLabel="Search Sessions"
            actions={settings}
            end={props.account ? <AccountButton account={account} place="rail" /> : null}
          />
        </div>
      </DrawerActs.Provider>
    </div>
  )
}
