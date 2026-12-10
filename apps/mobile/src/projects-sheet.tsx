/**
 * A server's projects, in a sheet from the bottom, with two faces. The list: the projects opened
 * on this server (the open one marked), the folders its chats were in that are no project yet,
 * and "Open folder…". The walk: a folder's subfolders read through localixd (a tap goes in), the
 * crumbs from `/` above them (a tap goes up), and at the foot the one action, opening the folder
 * shown. Opening a project starts the page again in it (`openProject`).
 */
import { Button } from '@localix-code/ui'
import type { Request } from '@localix-code/runtime'
import { Check, ChevronLeft, ChevronRight, Folder, FolderOpen, FolderPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'

import type { Folder as Place } from './folders.ts'
import { folderCrumbs, folderName, subfolders } from './folders.ts'
import { PRESS } from './kit/shared/lib/kit.ts'
import { cn } from './kit/shared/lib/utils.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'

export interface ProjectsSheetProps {
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  readonly request: Request
  readonly server: string
  /** The project open now. */
  readonly folder: string
  /** This server's projects as localixd keeps them for every client, the open one first. */
  readonly projects: readonly string[]
  /** Folders the server's chats were in. */
  readonly seen: readonly string[]
  readonly openFolder: (path: string) => void
}

const ROW = cn(
  'flex min-h-14 w-full min-w-0 items-center gap-3 rounded-xl px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/80',
  PRESS.row,
)

function Row(props: {
  readonly icon: ReactNode
  readonly label: string
  readonly detail?: string
  readonly end?: ReactNode
  readonly onSelect: () => void
}) {
  return (
    <button type="button" className={ROW} onClick={props.onSelect}>
      <span className="grid size-6 shrink-0 place-items-center text-muted-foreground">
        {props.icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] [overflow-wrap:anywhere]">{props.label}</span>
        {props.detail ? (
          <span className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
            {props.detail}
          </span>
        ) : null}
      </span>
      {props.end}
    </button>
  )
}

function Heading({ children }: { readonly children: string }) {
  return <h3 className="phone-settings-title pt-2 pb-2">{children}</h3>
}

function List(props: ProjectsSheetProps & { readonly walk: () => void }) {
  const { folder, projects, seen, openFolder, server, walk } = props
  const others = seen.filter((path) => !projects.includes(path))
  return (
    <div className="phone-arrive flex flex-col px-4 pb-6">
      <Heading>{`Projects on ${server}`}</Heading>
      {projects.map((path) => (
        <Row
          key={path}
          icon={<Folder className="size-5 stroke-[1.5]" />}
          label={folderName(path)}
          detail={path}
          end={path === folder ? <Check className="size-4 shrink-0" /> : null}
          onSelect={() => (path === folder ? props.setOpen(false) : openFolder(path))}
        />
      ))}
      {others.length > 0 ? <Heading>From chats</Heading> : null}
      {others.map((path) => (
        <Row
          key={path}
          icon={<Folder className="size-5 stroke-[1.5]" />}
          label={folderName(path)}
          detail={path}
          onSelect={() => openFolder(path)}
        />
      ))}
      <div className="mt-2">
        <Row
          icon={<FolderPlus className="size-5 stroke-[1.5]" />}
          label="Open folder…"
          onSelect={walk}
        />
      </div>
    </div>
  )
}

type Listed = { readonly folders: readonly Place[] } | { readonly note: string } | null

function useSubfolders(request: ProjectsSheetProps['request'], at: string): Listed {
  const [listed, setListed] = useState<Listed>(null)
  useEffect(() => {
    let live = true
    setListed(null)
    request('_ai.localix/files/list', { root: at, path: '' })
      .then((answer) => live && setListed({ folders: subfolders(at, answer) }))
      .catch(() => live && setListed({ note: 'This folder could not be read.' }))
    return () => {
      live = false
    }
  }, [request, at])
  return listed
}

function Walk(props: {
  readonly request: ProjectsSheetProps['request']
  readonly start: string
  readonly back: () => void
  readonly openFolder: (path: string) => void
}) {
  const [at, setAt] = useState(props.start)
  const listed = useSubfolders(props.request, at)
  return (
    <div className="phone-arrive relative flex min-h-0 flex-1 flex-col">
      <div className="relative z-10 flex shrink-0 items-center gap-1 px-2">
        <button
          type="button"
          aria-label="Back to projects"
          className={cn('grid size-11 shrink-0 place-items-center rounded-xl', PRESS.row)}
          onClick={props.back}
        >
          <ChevronLeft className="size-5" />
        </button>
        <nav aria-label="Folder" className="phone-walk-crumbs">
          {folderCrumbs(at).map((crumb, index, all) => (
            <button
              key={crumb.path}
              type="button"
              aria-current={index === all.length - 1 ? 'location' : undefined}
              onClick={() => setAt(crumb.path)}
            >
              {crumb.name}
            </button>
          ))}
        </nav>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-28">
        {listed === null ? <p className="phone-quiet">Reading…</p> : null}
        {listed !== null && 'note' in listed ? <p className="phone-quiet">{listed.note}</p> : null}
        {listed !== null && 'folders' in listed && listed.folders.length === 0 ? (
          <p className="phone-quiet">No folders inside.</p>
        ) : null}
        {listed !== null && 'folders' in listed
          ? listed.folders.map((each) => (
              <Row
                key={each.path}
                icon={<Folder className="size-5 stroke-[1.5]" />}
                label={each.name}
                end={<ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                onSelect={() => setAt(each.path)}
              />
            ))
          : null}
      </div>
      <div className="phone-sheet-foot">
        <Button look="ink" block onClick={() => props.openFolder(at)}>
          <span className="flex min-w-0 items-center justify-center gap-2">
            <FolderOpen className="size-5 shrink-0" />
            <span className="truncate">Open {folderName(at)}</span>
          </span>
        </Button>
      </div>
    </div>
  )
}

export function ProjectsSheet(props: ProjectsSheetProps) {
  const [walking, setWalking] = useState(false)
  useEffect(() => {
    if (!props.open) setWalking(false)
  }, [props.open])
  return (
    <MobileDrawer
      open={props.open}
      onOpenChange={props.setOpen}
      title={walking ? 'Open folder' : 'Projects'}
      showHeader={false}
      height={walking ? '88dvh' : 'auto'}
    >
      {walking ? (
        <Walk
          request={props.request}
          start={props.folder}
          back={() => setWalking(false)}
          openFolder={props.openFolder}
        />
      ) : (
        <List {...props} walk={() => setWalking(true)} />
      )}
    </MobileDrawer>
  )
}
