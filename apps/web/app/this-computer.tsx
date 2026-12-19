/**
 * The Web's start in a browser (TERM-122, TERM-150): sign-in first (`account-steps.tsx`), then
 * one list, the account's computers (`src/host/computer-list.ts`), on their link or away, each
 * reached through the relay once it is on (`src/host/computer-reach.ts`): by the account with no
 * code, or by the log once this browser joined it. The one whose key answers on this computer's
 * loopback port is This Computer, found with no code (`src/host/this-computer.ts`), first in the
 * list and opened when the address names none. An account with no computer opens the window with
 * none, its new chat Add Your Computer.
 */
import type { Joining } from '@localix-code/contracts'
import { answersHere, LOCAL_ADDRESS } from '@localix-code/transport-relay'
import { AddComputer } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect } from 'react'

import type { GateView, Opened } from '../src/host/account-gate.ts'
import { WEB_ACCOUNT } from '../src/host/account-place.ts'
import type { ComputerList } from '../src/host/computer-list.ts'
import { computerList, sessionAsk } from '../src/host/computer-list.ts'
import { computerReach } from '../src/host/computer-reach.ts'
import {
  followDoubt,
  followHidden,
  followNetwork,
  followWake,
  pageShown,
} from '../src/host/lifecycle.ts'
import { accountList } from '../src/host/machine-list.ts'
import { Machines } from '../src/host/machines.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { Platform } from '../src/host/platform/port.ts'
import { addressOf, findHere } from '../src/host/this-computer.ts'
import { showJoin } from '../src/window/join-step.tsx'
import { webAccount } from '../src/host/web-account.ts'
import { SignInFirst } from './account-steps.tsx'
import { NoMachine, noneParts } from './no-machine.tsx'
import type { WebSide } from './this-computer-window.tsx'
import { thisComputerWindow } from './this-computer-window.tsx'

/** What this page's device is called in the account's log. */
const deviceName = (): string => `Localix Code at ${location.host}`

/** Where this browser's request to the account's log stands, as a computer that admits by the
 *  log is told it: asked, refused, or none out. */
const JOINING: { readonly [At in GateView['at']]: Joining } = {
  sign_in: null,
  working: null,
  checking: null,
  enrol: 'asking',
  refused: 'refused',
  stopped: null,
  open: null,
}

/** The account's computers as the window lists them: watched while the page is shown, read
 *  again on its events (shown again, the network back, a connection's end), let go while hidden
 *  or signed out; each one's state with this browser's request, the one here (`here`) first as
 *  This Computer. */
function computersOf(account: PageAccount, opened: Opened, here: string | null) {
  const facts = () => ({ joining: JOINING[account.gate.view().at], tooOld: false })
  const list = computerList({
    first: opened.computers,
    ask: sessionAsk(opened),
    shown: () => pageShown(window),
    entries: (rows) => accountList(rows, here, 'This Computer', facts),
  })
  const unsubGate = account.gate.subscribe(() => {
    if (account.gate.view().at === 'sign_in') list.stop()
    list.changed()
  })
  const resetRefresh = () => {
    list.stop()
    void list.refresh()
    void opened.session.refresh().catch(() => undefined)
  }
  const shown = () => {
    if (pageShown(window)) resetRefresh()
  }
  const focused = () => {
    void list.refresh()
    void opened.session.refresh().catch(() => undefined)
  }
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) resetRefresh()
  }
  const unfollowHidden = followHidden(window, list.stop)
  // Mobile and minimized desktop browsers may resume from sleep or switch networks without firing
  // `hidden` first, leaving an old long-poll socket hanging or a session keep deadline overdue:
  // abort stale long-polls, extend the session deadline, and read fresh on wake.
  window.addEventListener('online', resetRefresh)
  window.addEventListener('focus', focused)
  window.addEventListener('pageshow', onPageShow)
  document.addEventListener('visibilitychange', shown)
  document.addEventListener('resume', resetRefresh)
  if (pageShown(window)) void list.refresh()
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    list.stop()
    unsubGate()
    unfollowHidden()
    window.removeEventListener('online', resetRefresh)
    window.removeEventListener('focus', focused)
    window.removeEventListener('pageshow', onPageShow)
    document.removeEventListener('visibilitychange', shown)
    document.removeEventListener('resume', resetRefresh)
  }
  return { list, dispose }
}

/** Disposes window-scoped account listeners when the opened window unmounts. */
function Owned(props: { readonly dispose: () => void; readonly children: ReactNode }) {
  useEffect(() => () => props.dispose(), [props.dispose])
  return props.children
}

/** A computer taken off the account's list; the window reads the list again, and with none left
 *  it opens anew on Add Your Computer. */
const removeOf = (opened: Opened, list: ComputerList) => async (id: string) => {
  const done = await opened.session.forget(id)
  await list.refresh()
  if (list.rows().length === 0) location.reload()
  return done
}

/** Whether any localixd port on this computer answers (the stack's or the installed app's). */
async function hasLocalDaemon(local: string): Promise<boolean> {
  const checks =
    local === LOCAL_ADDRESS
      ? [answersHere(local)]
      : [answersHere(local), answersHere(LOCAL_ADDRESS)]
  const results = await Promise.all(checks)
  return results.some(Boolean)
}

/** The window of an account with no computer: Add Your Computer in its new chat. Shown again,
 *  the list is read, and a computer that came opens the page anew onto it. */
function NoComputerYet(props: {
  readonly parts: ReturnType<typeof noneParts>
  readonly opened: Opened
  readonly installed: boolean
}) {
  useEffect(
    () =>
      followWake(window, () => {
        void props.opened.session.computers().then(
          (found) => found !== 'ended' && found.length > 0 && location.reload(),
          () => undefined,
        )
      }),
    [props.opened],
  )
  return <NoMachine parts={props.parts} ways={<AddComputer installed={props.installed} />} />
}

/** The window the account opened onto: its computers, This Computer first where one is here. */
async function openedWindow(
  platform: Platform,
  account: PageAccount,
  opened: Opened,
  hub: { readonly machines: Machines; readonly own: (dispose: () => void) => void },
): Promise<ReactNode> {
  const local = addressOf(location.search)
  if (opened.computers.length === 0) {
    const installed = await hasLocalDaemon(local)
    return <NoComputerYet parts={noneParts(account)} opened={opened} installed={installed} />
  }
  const { session } = opened
  const reach = { reach: session.reach(), scope: session.scope }
  const here = await findHere(reach, local, opened.computers)
  const { list, dispose } = computersOf(account, opened, here)
  if (account.opened() !== opened) {
    dispose()
    return null
  }
  hub.own(dispose)
  const web: WebSide = {
    account,
    others: list,
    reach: computerReach({
      opened,
      row: list.online,
      joined: account.gate.joined,
      local,
      ended: () => void list.refresh(),
    }),
    left: () => location.reload(),
    machines: hub.machines,
    scope: session.scope,
    join: showJoin,
    remove: removeOf(opened, list),
  }
  const node = await thisComputerWindow(platform, {
    machine: null,
    named: { name: 'This Computer', detail: 'Localix Code on this computer', self: 'This browser' },
    web,
  })
  return <Owned dispose={dispose}>{node}</Owned>
}

export function browserWindow(platform: Platform): Promise<ReactNode> {
  // The page's machines hear the network, and the account's fresh tokens once it opened.
  const machines = new Machines()
  followNetwork(window, machines)
  followDoubt(window, machines)
  const refreshed = () => {
    const opened = account.opened()
    if (opened !== null) machines.tokenRefreshed(opened.session.scope)
  }
  // Made first: it reads an answer from the issuer in the address, then puts the address back.
  const account = webAccount(WEB_ACCOUNT, refreshed, deviceName())
  let activeScope: Opened['session']['scope'] | null = null
  let stopOpened: (() => void) | null = null
  const dropOpened = () => {
    const stop = stopOpened
    stopOpened = null
    stop?.()
  }
  account.subscribe(() => {
    const now = account.opened()?.session.scope ?? null
    if (now !== null) activeScope = now
    else if (activeScope !== null && account.gate.view().at === 'sign_in') {
      const gone = activeScope
      activeScope = null
      dropOpened()
      void machines.signedOut(gone)
    }
  })
  const own = (dispose: () => void) => {
    dropOpened()
    stopOpened = dispose
  }
  const open = (opened: Opened) => openedWindow(platform, account, opened, { machines, own })
  return Promise.resolve(<SignInFirst account={account} self="this browser" open={open} />)
}
