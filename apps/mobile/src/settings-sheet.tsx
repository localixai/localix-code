/**
 * The phone's settings, in a sheet from the bottom, in sections as the editor's and Remote's are:
 * the server (the one connected now, what it says of itself, the list of servers and its own
 * form), the agents (the agents panel the ui draws, where each is added, signed in or taken away),
 * and the app (its version, and Buy Us a Coffee).
 */
import type { PageStore } from '@localix-code/ui'
import { Bot, ChevronRight, Coffee, Pencil, Server } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { useSyncExternalStore } from 'react'

import { PRESS } from './kit/shared/lib/kit.ts'
import { cn } from './kit/shared/lib/utils.ts'
import type { Daemons } from './connections.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import { openSupport } from './support.ts'
import { folderName } from './folders.ts'
import { stateOf } from './servers-sheet.tsx'

export interface SettingsSheetProps {
  readonly store: PageStore
  readonly daemons: Daemons
  readonly version: string
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  /** Opens the list of servers. */
  readonly servers: () => void
  /** Opens the connected server's form. */
  readonly edit: () => void
}

const ROW = cn(
  'flex min-h-12 w-full min-w-0 items-center gap-3 px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/80',
  PRESS.row,
)

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="px-4 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      <div className="phone-settings-group flex flex-col overflow-hidden rounded-2xl">
        {children}
      </div>
    </section>
  )
}

function Row(props: {
  readonly icon: ComponentType<{ className?: string }>
  readonly label: string
  readonly detail?: string
  readonly onSelect?: () => void
}) {
  const { icon: Glyph, label, detail, onSelect } = props
  const body = (
    <>
      <Glyph className="size-5 shrink-0 stroke-[1.5] text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px]">{label}</span>
        {detail ? <span className="truncate text-xs text-muted-foreground">{detail}</span> : null}
      </span>
      {onSelect ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" /> : null}
    </>
  )
  return onSelect ? (
    <button type="button" className={ROW} onClick={onSelect}>
      {body}
    </button>
  ) : (
    <div className={cn(ROW, 'pointer-events-none')}>{body}</div>
  )
}

export function SettingsSheet(props: SettingsSheetProps) {
  const { store, daemons, version, open, setOpen, servers, edit } = props
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { current } = daemons
  const state = stateOf(view.connection.phase, view.connection.daemon?.version ?? null)
  const then = (act: () => void) => () => {
    setOpen(false)
    act()
  }
  return (
    <MobileDrawer open={open} onOpenChange={setOpen} title="Settings" showHeader={false}>
      <div className="flex flex-col gap-6 px-3 pt-1 pb-6">
        <Section title="Server">
          <Row
            icon={Server}
            label={current.name}
            detail={`${state} · ${folderName(current.folder)}`}
            onSelect={servers}
          />
          <Row icon={Pencil} label="Edit server" onSelect={edit} />
        </Section>
        <Section title="Agents">
          <Row
            icon={Bot}
            label="Agents"
            detail={`${view.connection.harnesses.length} on this server`}
            onSelect={then(() => store.receive({ type: 'show', screen: 'agents' }))}
          />
        </Section>
        <Section title="About">
          <Row icon={LabMark} label="Localix Code" detail={`Version ${version}`} />
          <Row
            icon={Coffee}
            label="Buy Us a Coffee"
            detail="Support the lab"
            onSelect={openSupport}
          />
        </Section>
      </div>
    </MobileDrawer>
  )
}

/** The lab's bird, the app's own mark, at an icon's size. */
function LabMark({ className }: { readonly className?: string }) {
  return <span aria-hidden="true" className={cn('phone-lab-mark', className)} />
}
