/**
 * The sheets of the phone app's machines, over its window: adding a machine (the two places, this
 * phone's server set up in the sheet, how a computer joins the account), also as a page another
 * sheet opens (`adding`: the sheet of where the person works), and a server's own sheet and its
 * keys. A machine made opens at once, the page starting again on it.
 */
import type { PhoneAgent } from '@localix-code/contracts'
import type { AccountAsk, AddPlace, OnThisPhone, StatusLine } from '@localix-code/ui'
import {
  AddPlaces,
  AddServer,
  ServerActs,
  ServerKeys,
  ServerPower,
  ServerSheet,
  ServerState,
  useServer,
} from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { machineKey } from '../src/host/phone/machines.ts'
import { AGENT_MARKS } from '../src/host/phone/marks.ts'
import { AGENT_NAMES } from '../src/host/phone/names.ts'
import type { Reaches } from './phone-reach.ts'

/** Where the page's Localix Account stands, which a computer joins: open, or not (the sign-in
 *  put off, TERM-162), its Sign In then bringing the ways in back (`sign-in-later.tsx`). The
 *  window is made again once it opens, so what it is now is all it needs. */
export const accountNeed = (reaches: Reaches): AccountAsk | undefined => {
  const { account } = reaches
  if (account === null) return undefined
  return {
    need: account.opened() === null ? 'out' : 'in',
    signIn: () => account.ask(),
  }
}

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

/** A server of this phone as the parts of its page in Settings' Machines (`MachinesSlot.own`):
 *  start or stop under its state, and what else is done to it after its pages. */
function OwnTop(props: { readonly reaches: Reaches; readonly id: string }) {
  const server = useServer(props.reaches.servers, props.id)
  return server ? <ServerPower servers={props.reaches.servers} server={server} /> : null
}

function OwnEnd(props: {
  readonly reaches: Reaches
  readonly id: string
  readonly keys: (id: string) => void
}) {
  const server = useServer(props.reaches.servers, props.id)
  return server ? (
    <ServerActs
      servers={props.reaches.servers}
      server={server}
      names={AGENT_NAMES}
      keys={props.keys}
      removed={() => location.assign(location.pathname)}
    />
  ) : null
}

function OwnState(props: {
  readonly reaches: Reaches
  readonly id: string
  readonly running: StatusLine
}) {
  const server = useServer(props.reaches.servers, props.id)
  return server ? <ServerState server={server} running={props.running} /> : <>{props.running()}</>
}

export const ownParts = (reaches: Reaches, id: string, keys: (id: string) => void) => ({
  status: (running: StatusLine) => <OwnState reaches={reaches} id={id} running={running} />,
  top: <OwnTop reaches={reaches} id={id} />,
  end: <OwnEnd reaches={reaches} id={id} keys={keys} />,
})

export interface Sheets {
  /** Opens Add Computer: on a place already chosen, its page at once; none, the choice. */
  readonly add: (at?: AddPlace) => void
  /** The places to add a machine, as a page of another sheet's stack. */
  readonly adding: ReactNode
  readonly manage: (id: string) => void
  /** Opens the keys of a server's agents. */
  readonly keys: (id: string) => void
  readonly sheets: ReactNode
}

/** The sheets; `first` opens a server's own sheet at once (one being set up). */
export function useSheets(reaches: Reaches, first: string | null): Sheets {
  const { servers } = reaches
  const [adding, setAdding] = useState<{ readonly at: AddPlace | null } | null>(null)
  const account = accountNeed(reaches)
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
        open={adding !== null}
        at={adding?.at ?? null}
        close={() => setAdding(null)}
        servers={servers}
        marks={AGENT_MARKS}
        create={create}
        account={account}
      />
      <ServerSheet
        servers={servers}
        id={manage}
        close={() => setManage(null)}
        names={AGENT_NAMES}
        openAgents={null}
        removed={() => location.assign(location.pathname)}
      />
      <ServerKeys servers={servers} id={keys} close={() => setKeys(null)} />
    </>
  )
  const places = (
    <AddPlaces servers={servers} marks={AGENT_MARKS} create={create} account={account} />
  )
  return {
    add: (at) => setAdding({ at: at ?? null }),
    adding: places,
    manage: setManage,
    keys: setKeys,
    sheets,
  }
}
