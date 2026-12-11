/**
 * The phone's drawer: glass across the whole screen, the chat showing through it blurred. At its
 * top, where the person is, each a large row: the server (its sheet switches and adds servers) and
 * the project (its sheet opens another folder); under them two pages, swiped or tapped
 * (`DrawerPages`): the chats (the list the editor's history shows) and the project's files (the
 * tree; a file opens in its sheet over the drawer); past the last page a swipe closes the drawer.
 * At its foot, floating, New Chat and a capsule
 * of search, Buy Us a Coffee and settings. Search turns the foot into a field that narrows the chats. The menu
 * button over the chat or a swipe to the right across it opens the drawer (`drawer-pull.ts`); a swipe back, the
 * system's Back or going somewhere from it closes it.
 */
import type { Request } from '@localix-code/runtime'
import type { PageStore } from '@localix-code/ui'
import {
  fitTerminal,
  SessionList,
  TerminalList,
  terminalFont,
  useSessionManage,
} from '@localix-code/ui'
import type { LucideIcon } from 'lucide-react'
import { Coffee, FolderOpen, Search, Server, Settings, SquarePen, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { DrawerPages } from './drawer-pages.tsx'
import { useDrawerPull } from './drawer-pull.ts'
import { openSupport } from './support.ts'
import { FileTree } from './file-tree.tsx'
import type { Daemons } from './connections.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import { useConnectionName } from './connection-name.ts'
import { folderName } from './folders.ts'

export interface DrawerProps {
  readonly store: PageStore
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  readonly request: Request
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
  const { manage, questions } = useSessionManage(store)
  return (
    <>
      {questions}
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
        manage={manage}
      />
    </>
  )
}

/**
 * The size a terminal opens at before its view measures itself: the phone's width, and about the
 * half of its height the keyboard leaves.
 */
const firstSize = () => fitTerminal(window.innerWidth, window.innerHeight * 0.5, terminalFont())

/**
 * The person's terminals on this server, those opened on the computer among them: one opens in
 * place of the chat, sized to this phone. The list is asked again each time the page is drawn.
 */
function Terminals(props: {
  readonly store: PageStore
  readonly folder: string
  readonly close: () => void
}) {
  const { store, folder, close } = props
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  useEffect(() => store.host.post({ type: 'term.list' }), [store])
  return (
    <TerminalList
      list={view.terminals.list}
      open={(id) => {
        close()
        store.host.post({ type: 'term.show', id, ...firstSize() })
      }}
      start={() => {
        close()
        store.host.post({ type: 'term.new', cwd: folder, ...firstSize() })
      }}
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
  // Pulled out by a finger, the drawer was felt as it passed its point of no return; its
  // opening plays nothing more.
  const [pulled, setPulled] = useState(false)
  const pull = useCallback(() => {
    setPulled(true)
    setOpen(true)
  }, [setOpen])
  useDrawerPull(open, pull, setOpen)
  useEffect(() => {
    if (open) return
    setQuery(null)
    setPulled(false)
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
      quietOpen={pulled}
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
                id: 'terminals',
                label: 'Terminals',
                body: <Terminals store={store} folder={folder} close={() => setOpen(false)} />,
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
