/**
 * The phone app's own server, around the window (TERM-182): a computer of the person's taken instead
 * of it at the start (`phone-start.tsx`), its repair as it goes, and its screen while it does not run. Each is the ui's (`packages/ui/src/servers`), given the shell's servers here.
 */
import type { PhoneServer } from '@localix-code/contracts'
import {
  Button,
  ComputerWays,
  FirstHint,
  ServerActs,
  ServerHome,
  ServerRepair,
  ServerSheet,
} from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useState } from 'react'

import type { PageAccount } from '../src/host/page-account.ts'
import type { PhoneHost } from '../src/host/phone/servers.ts'

/** The other place agents may run: a computer of the person's, which joins the account. It shows by
 *  itself once it did. Signed out, the account comes first. */
export function OrComputer({ account }: { readonly account: PageAccount }) {
  return account.opened() === null ? (
    <>
      <FirstHint>Sign in here and on the computer with one account.</FirstHint>
      <Button look="ink" block onClick={() => account.ask()}>
        Sign In
      </Button>
    </>
  ) : (
    <>
      <FirstHint>Install Localix Code there and sign in. It appears here.</FirstHint>
      <ComputerWays />
    </>
  )
}

/** A server's repair, watched to its end. */
export const PhoneRepair = (props: {
  readonly servers: PhoneHost
  readonly server: PhoneServer
  readonly open: () => void
}) => <ServerRepair {...props} />

/** What a person does to a server or beside it, wherever they stand. */
export interface ServerMoves {
  /** Its steps are taken again, and watched. */
  readonly repairing: (id: string) => void
  /** Begins another. */
  readonly another: () => void
}

/** What is done to a server, as rows of its page in the window. */
export const serverActs = (servers: PhoneHost, id: string, moves: ServerMoves): ReactNode => {
  const server = servers.snapshot().find((each) => each.id === id)
  return server === undefined ? null : (
    <ServerActs
      key={id}
      servers={servers}
      server={server}
      repairing={() => moves.repairing(id)}
      another={moves.another}
    />
  )
}

/** A server that does not run, in the window's place. */
export function StoppedServer(props: {
  readonly servers: PhoneHost
  readonly server: PhoneServer
  /** The phone's other computers, by their list, and the way to each. */
  readonly others: readonly PhoneServer[]
  readonly pick: (id: string) => void
  readonly moves: ServerMoves
  /** A computer of the account to turn to instead; none where there is none. */
  readonly computer: { readonly name: string; readonly go: () => void } | null
}) {
  const { servers, server, others, pick, moves, computer } = props
  const [managing, setManaging] = useState(false)
  return (
    <div className="lx-ground lx-viewport">
      <ServerHome
        servers={servers}
        server={server}
        others={others}
        pick={pick}
        manage={() => setManaging(true)}
        computer={computer}
      />
      <ServerSheet
        servers={servers}
        server={server}
        open={managing}
        close={() => setManaging(false)}
        repairing={() => moves.repairing(server.id)}
        another={moves.another}
      />
    </div>
  )
}
