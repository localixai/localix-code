/**
 * Adding a machine, in the ui's sheet: the two places (`WhereChoice`), then on this phone the
 * agents to put in its server and Set up (the new server's sheet shows its install), or on the
 * person's computer how it joins the account (`JoinLine`), the same steps the first screen
 * takes.
 */
import type { PhoneAgent, PhoneServers } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Drawer } from '../controls/drawer.tsx'
import { JoinLine } from '../first-run/computer-setup.tsx'
import { ServerNew } from './server-new.tsx'
import type { AgentMarks } from './server-new.tsx'
import { WhereChoice } from '../first-run/where-choice.tsx'

export interface AddServerProps {
  readonly open: boolean
  readonly close: () => void
  readonly servers: PhoneServers
  readonly marks: AgentMarks
  /** Makes a server on this phone with these agents. */
  readonly create: (agents: readonly PhoneAgent[]) => Promise<void>
}

type Place = 'choose' | 'phone' | 'computer'

const TITLES: { readonly [P in Place]: string } = {
  choose: 'Add Computer',
  phone: 'On this phone',
  computer: 'On your computer',
}

export function AddServer(props: AddServerProps) {
  const { open, close, servers, marks, create } = props
  const [place, setPlace] = useState<Place>('choose')
  const shut = () => {
    close()
    setPlace('choose')
  }
  const bodies: { readonly [P in Place]: () => ReactNode } = {
    choose: () => (
      <WhereChoice phone={() => setPlace('phone')} computer={() => setPlace('computer')} />
    ),
    phone: () => <ServerNew servers={servers} marks={marks} base act="Set up" done={create} />,
    computer: () => <JoinLine />,
  }
  return (
    <Drawer open={open} close={shut} title={TITLES[place]} fit>
      <div className="lx-server-sheet">{bodies[place]()}</div>
    </Drawer>
  )
}
