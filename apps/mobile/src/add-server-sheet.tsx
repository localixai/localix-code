/**
 * Adding a server, in a sheet from the bottom: on this phone (one tap: the agents to put in it,
 * then Set up, and the new server's sheet shows its install) or on another machine (the form of
 * its port, token and folder). Where the app cannot run a server (the page alone in a browser),
 * the form opens at once instead.
 */
import { Laptop, Smartphone } from 'lucide-react'
import { useState } from 'react'

import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'
import type { Local } from './local.ts'
import { LocalNew } from './local-new.tsx'
import type { AgentKey } from './local-wire.ts'
import { Row } from './settings-parts.tsx'

export interface AddServerSheetProps {
  readonly open: boolean
  readonly close: () => void
  readonly local: Local
  /** Opens the form for a server on another machine. */
  readonly another: () => void
  /** Makes a server on this phone with these agents. */
  readonly create: (agents: readonly AgentKey[]) => Promise<void>
}

export function AddServerSheet({ open, close, local, another, create }: AddServerSheetProps) {
  const [phone, setPhone] = useState(false)
  const shut = () => {
    close()
    setPhone(false)
  }
  return (
    <MobileDrawer
      open={open}
      onOpenChange={(next) => (next ? undefined : shut())}
      title="Add server"
      height="auto"
      showHeader={false}
    >
      <div className="flex flex-col gap-5 px-4 pt-1 pb-8">
        {phone ? (
          <LocalNew local={local} base act="Set up" done={create} />
        ) : (
          <div className="phone-settings-group">
            <Row
              icon={Smartphone}
              label="On this phone"
              detail="Ubuntu, localixd and your agents, in one tap"
              onSelect={() => setPhone(true)}
            />
            <Row
              icon={Laptop}
              label="Another machine"
              detail="localixd's port and a device token"
              onSelect={() => {
                shut()
                another()
              }}
            />
          </div>
        )}
      </div>
    </MobileDrawer>
  )
}
