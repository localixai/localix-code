/**
 * The Web's start in a browser (TERM-122): sign-in first (`account-steps.tsx`), then one list of
 * machines, the account's (`src/host/machine-list.ts`), each reached through the relay. The one
 * whose key answers on this computer's loopback port is This Computer, found with no code
 * (`src/host/this-computer.ts`), first in the list and opened when the address names none. An
 * account with no machine yet opens the window with none, its new chat the one command that
 * installs localixd on a computer.
 */
import { AddMachine, InstallFirst } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useState } from 'react'

import type { Opened } from '../src/host/account-gate.ts'
import { WEB_ACCOUNT } from '../src/host/account-place.ts'
import { followNetwork } from '../src/host/lifecycle.ts'
import { accountList, readAgain } from '../src/host/machine-list.ts'
import { Machines } from '../src/host/machines.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { Platform } from '../src/host/platform/port.ts'
import { relayConnect } from '../src/host/relay-host.ts'
import { addressOf, findHere } from '../src/host/this-computer.ts'
import { webAccount } from '../src/host/web-account.ts'
import { SignInFirst } from './account-steps.tsx'
import { NoMachine, noneParts } from './no-machine.tsx'
import type { WebSide } from './this-computer-window.tsx'
import { thisComputerWindow } from './this-computer-window.tsx'

/** What this page's device is called in the account's log. */
const deviceName = (): string => `Localix Code at ${location.host}`

/** A new connection to the account's machine `id` at each call: this computer's own port
 *  first, should the machine be this computer, else the relay. Each waits until this browser is
 *  in the account's log (`joined`): a machine talks only to the devices its log holds, so asked
 *  sooner it would refuse this one for good. */
const reachOf = (account: PageAccount, opened: Opened, local: string) => (id: string) => {
  const connect = relayConnect({
    reach: opened.session.reach,
    scope: opened.session.scope,
    machine: id,
    local,
    opened: opened.session.opened,
  })
  return () => account.gate.joined.then(connect)
}

/** The window of an account with no machine on: its new chat says so, and Add Machine opens the
 *  line another computer runs (no key: no machine of the account is in use to make one). */
function NoMachineYet(props: {
  readonly parts: ReturnType<typeof noneParts>
  readonly offline: readonly string[]
}) {
  const [adding, setAdding] = useState(false)
  const add = () => setAdding(true)
  return (
    <NoMachine
      parts={props.parts}
      ways={<InstallFirst offline={props.offline} add={add} />}
      add={add}
      over={<AddMachine open={adding} close={() => setAdding(false)} />}
    />
  )
}

/** The window the account opened onto: its machines, This Computer first where one is here. */
async function openedWindow(
  platform: Platform,
  account: PageAccount,
  opened: Opened,
  machines: Machines,
): Promise<ReactNode> {
  const local = addressOf(location.search)
  if (opened.machines.length === 0) {
    const parts = noneParts(account)
    return <NoMachineYet parts={parts} offline={opened.offline} />
  }
  const { session } = opened
  const reach = { reach: session.reach(), scope: session.scope }
  const here = await findHere(reach, local, opened.machines)
  // Read again when a computer joins the account (Add Another Computer hears it), as the session
  // asks then: the list the relay has of the account's machines online.
  const listed = (found: Parameters<typeof accountList>[0]) =>
    accountList(found, here, 'This Computer')
  const others = readAgain(listed(opened.machines), () =>
    session.machines().then((found) => {
      // The session is gone: the gate says so; the list stays as it was.
      if (found === 'ended') throw new Error('the session ended')
      return listed(found)
    }),
  )
  const web: WebSide = {
    account,
    others,
    reach: reachOf(account, opened, local),
    left: () => location.reload(),
    machines,
    scope: opened.session.scope,
  }
  return thisComputerWindow(platform, {
    machine: null,
    named: { name: 'This Computer', detail: 'localixd on this computer', self: 'This browser' },
    web,
  })
}

export function browserWindow(platform: Platform): Promise<ReactNode> {
  // The page's machines hear the network, and the account's fresh tokens once it opened.
  const machines = new Machines()
  followNetwork(window, machines)
  const refreshed = () => {
    const opened = account.opened()
    if (opened !== null) machines.tokenRefreshed(opened.session.scope)
  }
  // Made first: it reads an answer from the issuer in the address, then puts the address back.
  const account = webAccount(WEB_ACCOUNT, refreshed, deviceName())
  const open = (opened: Opened) => openedWindow(platform, account, opened, machines)
  return Promise.resolve(<SignInFirst account={account} self="this browser" open={open} />)
}
