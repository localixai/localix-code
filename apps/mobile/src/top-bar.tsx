/**
 * The phone's top bar, as a phone's chat app has it: no path, the drawer holds where the person is.
 * The drawer's button (a swipe to the right opens it too), the chat's title with its project and
 * server under it, and in a chat its menu (a new chat, rename, delete); a new chat says "New
 * chat" over the same line.
 */
import type { SessionId } from '@localix-code/contracts'
import type { PageStore } from '@localix-code/ui'
import { Menu, MoreVertical, Pencil, SquarePen, Trash2 } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { folderName } from './folders.ts'
import { ICON_BUTTON } from './kit/shared/lib/kit.ts'
import { cn } from './kit/shared/lib/utils.ts'
import { BreadcrumbList, BreadcrumbRow } from './kit/shared/ui/breadcrumb-rows.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from './kit/shared/ui/dropdown-menu.tsx'

/** The chat open now, for its menu's actions. */
export interface OpenChat {
  readonly id: SessionId
  readonly title: string
}

export interface TopBarProps {
  readonly store: PageStore
  readonly folder: string
  readonly server: string
  /** Opens the drawer. */
  readonly drawer: () => void
  readonly rename: (chat: OpenChat) => void
  readonly remove: (chat: OpenChat) => void
}

const BUTTON = cn(ICON_BUTTON.look, 'size-11 shrink-0')

function Titles({ title, place }: { readonly title: string; readonly place: string }) {
  return (
    <div className="phone-top-titles">
      <span className="phone-top-title">{title}</span>
      <span className="phone-top-place">{place}</span>
    </div>
  )
}

function ChatMenu(props: {
  readonly chat: OpenChat
  readonly canDelete: boolean
  readonly newChat: () => void
  readonly rename: () => void
  readonly remove: () => void
}) {
  return (
    // Not modal: a modal menu holds the page's pointer while a sheet it opens (Rename, Delete)
    // takes over, and the sheet, shutting, would give the page back that held state.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Chat actions" className={BUTTON}>
          <MoreVertical className="size-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={4} className="phone-menu">
        <BreadcrumbList>
          <BreadcrumbRow icon={<SquarePen />} label="New chat" onSelect={props.newChat} />
          <BreadcrumbRow icon={<Pencil />} label="Rename" onSelect={props.rename} />
          {props.canDelete ? (
            <BreadcrumbRow
              icon={<Trash2 />}
              label="Delete chat"
              className="phone-menu-danger"
              onSelect={props.remove}
            />
          ) : null}
        </BreadcrumbList>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function TopBar({ store, folder, server, drawer, rename, remove }: TopBarProps) {
  const { view, route } = useSyncExternalStore(store.subscribe, store.snapshot)
  // With no server there is no folder either: the server's word alone, not a bare "/".
  const place = folder === '' ? server : `${folderName(folder)} · ${server}`
  if (!('session' in route)) {
    return (
      <>
        <button type="button" aria-label="Menu" className={BUTTON} onClick={drawer}>
          <Menu className="size-5" />
        </button>
        <Titles title="New chat" place={place} />
        <span className="size-11 shrink-0" aria-hidden="true" />
      </>
    )
  }
  const row = view.sessions.find((each) => each.id === route.session)
  const chat: OpenChat = { id: route.session, title: row?.title || 'Untitled chat' }
  return (
    <>
      <button type="button" aria-label="Menu" className={BUTTON} onClick={drawer}>
        <Menu className="size-5" />
      </button>
      <Titles title={chat.title} place={place} />
      <ChatMenu
        chat={chat}
        canDelete={!view.connection.denied.includes('sessions.delete')}
        newChat={() => store.host.navigate({ kind: 'home' })}
        rename={() => rename(chat)}
        remove={() => remove(chat)}
      />
    </>
  )
}
