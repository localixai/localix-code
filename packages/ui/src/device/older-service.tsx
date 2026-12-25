/**
 * A device's tab on a computer whose localixd is from before devices (TERM-183). Where the newer one
 * is installed and the older was kept only for the work it runs (TERM-133), what is missing is a
 * restart: the tab offers it, asking first when it would end something. Elsewhere the computer
 * needs an update, which only a person there can give it.
 */
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { endedByRestart, RestartAsk } from '../home/restart-ask.tsx'
import type { PageStore } from '../page/store.ts'
import { usePageSelector } from '../workspace/snapshot.ts'
import { DeviceSaid } from './device-said.tsx'

export function OlderService({ store }: { readonly store: PageStore }) {
  const { kept, ends } = usePageSelector(store, ({ view }) => ({
    kept: view.connection.outdated !== undefined,
    ends: endedByRestart(view),
  }))
  const [asks, setAsks] = useState(false)
  const restart = () => store.host.post({ type: 'daemon.restart' })
  return kept ? (
    <DeviceSaid
      title="The service needs a restart"
      detail="An older one still runs work on this computer. Devices come with the new one."
    >
      <Button look="ink" onClick={() => (ends === null ? restart() : setAsks(true))}>
        Restart
      </Button>
      <RestartAsk ends={asks ? ends : null} restart={restart} close={() => setAsks(false)} />
    </DeviceSaid>
  ) : (
    <DeviceSaid
      title="This computer needs an update"
      detail="Update Localix Code on it to see its devices here."
    />
  )
}
