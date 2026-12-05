/**
 * The phone's drawer: glass across the whole screen, the chat showing through it blurred. At its
 * top, where the person is, each a large row: the server (its sheet switches and adds servers) and
 * the project (its sheet opens another folder); under them two pages, swiped or tapped
 * (`DrawerPages`): the chats (the list the editor's history shows) and the project's files (the
 * tree; a file opens in its sheet over the drawer); past the last page a swipe closes the drawer.
 * At its foot, floating, New Chat and a capsule
 * of search, Buy Us a Coffee and settings. Search turns the foot into a field that narrows the chats. The menu
 * button over the chat or a swipe to the right across it opens the drawer; a swipe back, the
 * system's Back or going somewhere from it closes it.
 */
import type { PageStore } from '@localix-code/ui'
import { SessionList } from '@localix-code/ui'
import type { LucideIcon } from 'lucide-react'
import { Coffee, FolderOpen, Search, Server, Settings, SquarePen, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { DrawerPages } from './drawer-pages.tsx'
import { openSupport } from './support.ts'
import { FileTree } from './file-tree.tsx'
import type { Daemons } from './connections.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import { useConnectionName } from './connection-name.ts'
import { folderName } from './folders.ts'
import { opensDrawer, swipeable } from './swipe.ts'

export interface DrawerProps {
  readonly store: PageStore
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  readonly request: (method: string, params: unknown) => Promise<unknown>
  /** The project: the folder new chats start in. */
  readonly folder: string
  readonly daemons: Daemons
  /** Opens a file of the project in its sheet. */
  readonly openFile: (path: string) => void
  readonly servers: () => void
  /** Opens the server's projects. */
  readonly projects: () => void
  readonly settings: () => void
}

/** Opens on a swipe to the right across the page while the drawer is shut. */
function useSwipeOpen(open: boolean, show: () => void): void {
  useEffect(() => {
    if (open) return undefined
    let start: { x: number; y: number } | null = null
    const begin = (event: TouchEvent): void => {
      const touch = event.touches[0]
      start =
        event.touches.length === 1 && touch && swipeable(event.target)
          ? { x: touch.clientX, y: touch.clientY }
          : null
    }
    const end = (event: TouchEvent): void => {
      const touch = event.changedTouches[0]
      if (start && touch && opensDrawer(start, { x: touch.clientX, y: touch.clientY })) show()
      start = null
    }
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchend', end, { passive: true })
    return () => {
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchend', end)
    }
  }, [open, show])
}

function BigRow(props: {
  readonly icon: LucideIcon
  readonly label: string
  readonly detail?: string
  readonly onSelect: () => void
}) {
  const { icon: Glyph, label, detail, onSelect } = props
  return (
    <button type="button" className="phone-big-row" onClick={onSelect}>
      <Glyph className="phone-big-glyph" strokeWidth={1.75} />
      <span className="phone-big-words">
        <span className="phone-big-label">{label}</span>
        {detail ? <span className="phone-big-detail">{detail}</span> : null}
      </span>
    </button>
  )
}

function Chats(props: {
  readonly store: PageStore
  readonly query: string
  readonly close: () => void
}) {
  const { store, query, close } = props
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  return (
    <SessionList
      rows={view.sessions}
      listing={view.listing}
      harnesses={view.connection.harnesses}
      folders={view.workspace.folders.map((folder) => folder.path)}
      open={(row) => {
        close()
        store.host.navigate({ kind: 'session', session: row.id })
      }}
      start={null}
      query={query}
    />
  )
}

/** The drawer's foot: New Chat and the capsule, or the search field while searching. */
function Foot(props: {
  readonly query: string | null
  readonly setQuery: (query: string | null) => void
  readonly newChat: () => void
  readonly settings: () => void
}) {
  const { query, setQuery, newChat, settings } = props
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (query !== null) field.current?.focus()
  }, [query !== null])
  if (query !== null) {
    return (
      <div key="search" className="phone-foot phone-arrive">
        <label className="phone-capsule phone-search">
          <Search className="size-5 shrink-0" />
          <input
            ref={field}
            type="search"
            value={query}
            placeholder="Search chats"
            aria-label="Search chats"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          type="button"
          aria-label="Stop searching"
          className="phone-capsule phone-capsule-icon"
          onClick={() => setQuery(null)}
        >
          <X className="size-5" />
        </button>
      </div>
    )
  }
  return (
    <div key="actions" className="phone-foot phone-arrive">
      <button type="button" className="phone-new" onClick={newChat}>
        <SquarePen className="size-[18px]" />
        <span>New chat</span>
      </button>
      <div className="phone-capsule">
        <button type="button" aria-label="Search chats" onClick={() => setQuery('')}>
          <Search className="size-5" />
        </button>
        <button
          type="button"
          aria-label="Buy Us a Coffee"
          title="Buy Us a Coffee"
          onClick={openSupport}
        >
          <Coffee className="size-5" />
        </button>
        <button type="button" aria-label="Settings" onClick={settings}>
          <Settings className="size-5" />
        </button>
      </div>
    </div>
  )
}

export function PhoneDrawer(props: DrawerProps) {
  const { store, open, setOpen, request, folder, daemons, openFile, servers, projects, settings } =
    props
  const [query, setQuery] = useState<string | null>(null)
  const serverName = useConnectionName(daemons.current, daemons.local)
  useSwipeOpen(open, () => setOpen(true))
  useEffect(() => {
    if (!open) setQuery(null)
  }, [open])
  const go = (then: () => void) => () => {
    setOpen(false)
    then()
  }
  const searching = query !== null
  return (
    <MobileDrawer
      open={open}
      onOpenChange={setOpen}
      title="Menu"
      edge="left"
      showHeader={false}
      glass
    >
      <div className="phone-glass-body">
        {searching ? null : (
          <nav aria-label="Where" className="phone-big-rows">
            <BigRow icon={Server} label={serverName} detail="Server" onSelect={servers} />
            <BigRow
              icon={FolderOpen}
              label={folderName(folder)}
              detail={folder}
              onSelect={projects}
            />
          </nav>
        )}
        {searching ? (
          <div className="phone-page phone-arrive">
            <Chats store={store} query={query ?? ''} close={() => setOpen(false)} />
          </div>
        ) : (
          <DrawerPages
            pages={[
              {
                id: 'chats',
                label: 'Chats',
                body: <Chats store={store} query="" close={() => setOpen(false)} />,
              },
              {
                id: 'files',
                label: 'Files',
                body: <FileTree root={folder} request={request} pick={openFile} />,
              },
            ]}
          />
        )}
        <Foot
          query={query}
          setQuery={setQuery}
          newChat={go(() => store.host.navigate({ kind: 'home' }))}
          settings={settings}
        />
      </div>
    </MobileDrawer>
  )
}
