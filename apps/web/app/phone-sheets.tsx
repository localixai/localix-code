/**
 * The sheets of the phone app's machines, over its window: adding a machine (the two places, this
 * phone's server set up in the sheet, how a computer joins the account), and a
 * server's own sheet and its keys. A machine made opens at once, the page starting again on it.
 */
import type { PhoneAgent } from '@localix-code/contracts'
import type { OnThisPhone } from '@localix-code/ui'
import { AddServer, ServerKeys, ServerSheet } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { machineKey } from '../src/host/phone/machines.ts'
import { AGENT_MARKS } from '../src/host/phone/marks.ts'
import { AGENT_NAMES } from '../src/host/phone/names.ts'
import type { Reaches } from './phone-reach.ts'

/** Opens machine `key` (`kind:id`), its last project, the page starting again. */
function openMachine(key: string): void {
  const url = new URL(location.href)
  url.searchParams.set('machine', key)
  url.searchParams.delete('project')
  location.assign(url)
}

/** This phone's own server for the first screen's steps: made, set up, then its chat opened. */
export const onThisPhone = (reaches: Reaches, setting: string | null): OnThisPhone => ({
  servers: reaches.servers,
  marks: AGENT_MARKS,
  setting,
  create: async (agents) => {
    const made = await reaches.servers.create('', agents)
    if (made === null) throw new Error('The app could not make the server.')
    return made.id
  },
  ready: (id) => openMachine(machineKey('phone', id)),
})

export interface Sheets {
  readonly add: () => void
  readonly manage: (id: string) => void
  readonly sheets: ReactNode
}

/** The sheets; `first` opens a server's own sheet at once (one being set up). */
export function useSheets(reaches: Reaches, first: string | null): Sheets {
  const { servers } = reaches
  const [adding, setAdding] = useState(false)
  const [manage, setManage] = useState<string | null>(first)
  const [keys, setKeys] = useState<string | null>(null)
  const create = async (agents: readonly PhoneAgent[]) => {
    const made = await servers.create('', agents)
    if (made === null) throw new Error('The app could not make the server.')
    openMachine(machineKey('phone', made.id))
  }
  const sheets = (
    <>
      <AddServer
        open={adding}
        close={() => setAdding(false)}
        servers={servers}
        marks={AGENT_MARKS}
        create={create}
      />
      <ServerSheet
        servers={servers}
        id={manage}
        close={() => setManage(null)}
        names={AGENT_NAMES}
        openAgents={null}
        keys={(id) => {
          setManage(null)
          setKeys(id)
        }}
        removed={() => location.assign(location.pathname)}
      />
      <ServerKeys servers={servers} id={keys} close={() => setKeys(null)} />
    </>
  )
  return { add: () => setAdding(true), manage: setManage, sheets }
}
