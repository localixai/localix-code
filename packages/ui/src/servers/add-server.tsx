/**
 * Adding a machine: the two places (`WhereChoice`), then, as the sheet's next page with Back to
 * them (`SheetStack`), on this phone the agents to put in its server and Set up (the new server's
 * sheet shows its install), or on the person's computer how it joins the account (`JoinLine`),
 * the same steps the first screen takes. The places are a page of any sheet's stack (`AddPlaces`:
 * the sheet of where the person works opens them over its computers) or a sheet of their own
 * (`AddServer`, from the computers screen), or opened on a place already chosen (`at`: the
 * window's own choice), that place's page alone. A computer joins the Localix Account, so where it
 * is not signed in its line is shown out of reach, with the account's Sign In… (`NeedsAccount`).
 */
import type { PhoneAgent, PhoneServers } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { Drawer } from '../controls/drawer.tsx'
import { SheetStack, useSheetStack } from '../controls/sheet-stack.tsx'
import { JoinPage } from '../first-run/computer-setup.tsx'
import { WhereChoice } from '../first-run/where-choice.tsx'
import type { AccountAsk } from '../home/needs-account.tsx'
import { ServerNew } from './server-new.tsx'
import type { AgentMarks } from './server-new.tsx'

export interface AddPlacesProps {
  readonly servers: PhoneServers
  readonly marks: AgentMarks
  /** Makes a server on this phone with these agents. */
  readonly create: (agents: readonly PhoneAgent[]) => Promise<void>
  /** Where the Localix Account stands, which a computer joins, and its sign-in; none, signed in. */
  readonly account?: AccountAsk | undefined
}

/** The two places a machine is added. */
export type AddPlace = 'phone' | 'computer'

export interface AddServerProps extends AddPlacesProps {
  readonly open: boolean
  readonly close: () => void
  /** The place already chosen (the window's own choice): its page at once, never the choice
   *  again; none, the choice first. */
  readonly at?: AddPlace | null
}

const TITLES: { readonly [P in AddPlace]: string } = {
  phone: 'On this phone',
  computer: 'On your computer',
}

/** Each place's page: this phone's server to set up, or the line a computer joins with. */
function placePage(at: AddPlace, props: AddPlacesProps): ReactNode {
  const { servers, marks, create, account } = props
  return (
    <div className="lx-server-sheet">
      {at === 'phone' ? (
        <ServerNew servers={servers} marks={marks} base act="Set up" done={create} />
      ) : (
        <JoinPage account={account} />
      )}
    </div>
  )
}

/** The two places, each opening its page over them, inside a sheet's stack. */
export function AddPlaces(props: AddPlacesProps) {
  const stack = useSheetStack()
  const push = (at: AddPlace) => stack?.push({ title: TITLES[at], body: placePage(at, props) })
  return (
    <div className="lx-server-sheet">
      <WhereChoice phone={() => push('phone')} computer={() => push('computer')} />
    </div>
  )
}

export function AddServer(props: AddServerProps) {
  const { open, close, at, ...places } = props
  const chosen = at ?? null
  return (
    <Drawer
      open={open}
      close={close}
      fit
      {...(chosen === null ? { title: 'Add Computer' } : { title: TITLES[chosen], head: {} })}
    >
      {chosen === null ? (
        <SheetStack>
          <AddPlaces {...places} />
        </SheetStack>
      ) : (
        placePage(chosen, places)
      )}
    </Drawer>
  )
}
