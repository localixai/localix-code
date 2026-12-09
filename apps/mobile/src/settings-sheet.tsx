/**
 * The phone's settings, in a sheet from the bottom, in sections as a phone's own settings are:
 * the server (the one connected now and its form), the agents and the plan's usage (the ui's own
 * panels), the app's look (`settings-appearance.tsx`), the hand (haptics), and About, with
 * where the app and the lab live (`settings-about.tsx`).
 */
import type { PageStore } from '@localix-code/ui'
import { Bot, Cpu, Gauge, Pencil, Server, Vibrate } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import type { Daemons } from './connections.ts'
import { folderName } from './folders.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import { prefs } from './prefs.ts'
import { About, OpenSource } from './settings-about.tsx'
import { UpdatesSection } from './settings-updates.tsx'
import type { Updates } from './update.ts'
import { useConnectionName } from './connection-name.ts'
import { Appearance } from './settings-appearance.tsx'
import { Row, Section, SwitchRow } from './settings-parts.tsx'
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
  /** The app's updates, when the app can take them; null in a browser. */
  readonly updates: Updates | null
}

export function SettingsSheet(props: SettingsSheetProps) {
  const { store, daemons, version, open, setOpen, servers, edit, updates } = props
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const { current } = daemons
  const currentName = useConnectionName(current, daemons.local)
  const state = stateOf(view.connection.phase, view.connection.daemon?.version ?? null)
  const then = (act: () => void) => () => {
    setOpen(false)
    act()
  }
  const hand = useSyncExternalStore(prefs.subscribe, prefs.get).haptics
  const show = (screen: 'agents' | 'usage' | 'daemon') =>
    then(() => store.receive({ type: 'show', screen }))
  return (
    <MobileDrawer open={open} onOpenChange={setOpen} title="Settings" showHeader={false}>
      <div className="flex flex-col gap-7 px-4 pt-1 pb-8">
        <Section title="Server">
          <Row
            icon={Server}
            label={currentName}
            detail={`${state} · ${folderName(current.folder)}`}
            onSelect={servers}
          />
          <Row icon={Pencil} label="Edit server" onSelect={edit} />
          <Row
            icon={Cpu}
            label="localixd"
            detail="Version, agents, chat settings"
            onSelect={show('daemon')}
          />
        </Section>
        <Section title="Agents">
          <Row
            icon={Bot}
            label="Agents"
            detail={`${view.connection.harnesses.length} on this server`}
            onSelect={show('agents')}
          />
          <Row icon={Gauge} label="Usage" detail="Plan limits" onSelect={show('usage')} />
        </Section>
        <Appearance />
        <Section title="App">
          <SwitchRow
            icon={Vibrate}
            label="Haptic feedback"
            detail="Taps, a reply's start and end"
            on={hand}
            turn={(on) => prefs.set({ haptics: on })}
          />
        </Section>
        {updates === null ? null : <UpdatesSection updates={updates} />}
        <About version={version} />
        <OpenSource />
      </div>
    </MobileDrawer>
  )
}
