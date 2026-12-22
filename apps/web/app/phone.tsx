/**
 * The phone app's machines (TERM-120, Android): the servers this phone runs for itself and the
 * machines of the person's Localix Account, as one list (`src/host/phone/machines.ts`). Its own
 * machine opens at once (`first-run.ts`); with none, the first screen asks where the agents should
 * run, each place a step of its own (this phone's agents, their install and then the chat; the way
 * to a computer by its code, or the account through the phone's browser); after Skip, the window
 * with no machine (`phone-none.tsx`), its new chat offering the same two places. With a machine, the window the Web shows for one
 * (`phone-machine.tsx`). A machine's token is asked at each connection and never kept by the page.
 */
import type { PhoneServer } from '@localix-code/contracts'
import { consoleLog } from '@localix-code/runtime'
import type { PageStore, NoticeTeller } from '@localix-code/ui'
import { cueOf, feelTouch, FirstScreen } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect } from 'react'

import { appAccount } from '../src/host/app-account.ts'
import { APP_ACCOUNT } from '../src/host/account-place.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { KeptShell } from '../src/host/phone/kept.ts'
import type { Platform } from '../src/host/platform/port.ts'
import { keptStore } from '../src/host/phone/kept.ts'
import { firstRun, keepLater } from '../src/host/phone/first-run.ts'
import type { FirstRun } from '../src/host/phone/first-run.ts'
import type { PhoneHost, ServersShell } from '../src/host/phone/servers.ts'
import { createPhoneHost } from '../src/host/phone/servers.ts'
import {
  followDoubt,
  followHidden,
  followNetwork,
  followWake,
  pageShown,
} from '../src/host/lifecycle.ts'
import { phoneComputers } from '../src/host/phone/computers.ts'
import { Machines } from '../src/host/machines.ts'
import { appSettings } from './app-settings.ts'
import { signInLater } from '../src/host/sign-in-later.ts'
import { SignInFirst } from './account-steps.tsx'
import { LivePhoneMachine, machinesNow } from './phone-machine.tsx'
import { noneParts } from './no-machine.tsx'
import { PhoneNoMachine } from './phone-none.tsx'
import { iconMenu } from './phone-icon.ts'
import type { Reaches } from './phone-reach.ts'
import { accountNeed, onThisPhone } from './phone-sheets.tsx'

/** A finished install in the hand: done when the server runs, a warning when it failed. */
function feelInstalls(host: PhoneHost): void {
  const seen = new Map<string, PhoneServer['phase']>()
  host.subscribe(() => {
    for (const server of host.snapshot().servers) {
      const cue = cueOf(seen.get(server.id), server.phase)
      seen.set(server.id, server.phase)
      if (cue !== null) feelTouch(cue)
    }
  })
}

/** The first screen, before this phone has a machine: alone, with Skip; on a server's install
 *  while one is being set up. */
function First(props: { readonly reaches: Reaches; readonly setting: string | null }) {
  const { reaches } = props
  return (
    <div className="lx-ground lx-viewport">
      <FirstScreen
        phone={onThisPhone(reaches, props.setting)}
        account={accountNeed(reaches)}
        first="start"
        skip={() => {
          keepLater(localStorage)
          location.reload()
        }}
      />
    </div>
  )
}

type Of<K extends FirstRun['kind']> = Extract<FirstRun, { kind: K }>

/** What each start shows before a machine's window; null where a window opens (a machine's,
 *  or after Skip the one with none, `phone-none.tsx`). */
const FIRST_RUNS: {
  readonly [K in FirstRun['kind']]: (run: Of<K>, reaches: Reaches) => ReactNode
} = {
  machine: () => null,
  install: (run, reaches) => <First reaches={reaches} setting={run.id} />,
  first: (_run, reaches) => <First reaches={reaches} setting={null} />,
  none: () => null,
}

/** What `run` shows before a machine's window, by its kind. */
const firstShown = (run: FirstRun, reaches: Reaches): ReactNode =>
  (FIRST_RUNS[run.kind] as (run: FirstRun, reaches: Reaches) => ReactNode)(run, reaches)

/** What the phone's platform gives its machines. */
export interface PhoneDeps {
  readonly servers: ServersShell
  /** The app's few secrets, kept by the shell outside the page's storage. */
  readonly kept: KeptShell
  /** Opens an address in the phone's own browser: a server's program asking (an agent's sign-in)
   *  or the account's sign-in. */
  readonly browse: (url: string) => Promise<void>
  /** The addresses the app is opened by; null where nothing opens it by one. */
  readonly returns: ((heard: (url: string) => void) => void) | null
  /** Whether the shell plays the hand's touches, so Settings may turn them off. */
  readonly haptics: boolean
  /** Watches an active machine store for reply/done/ask haptic cues. */
  readonly cues?: (store: PageStore) => () => void
  /** Delivers waiting notices to Android's native NotificationManager when away. */
  readonly notices?: NoticeTeller | null
  /** Hears what other apps share into this one (`Platform.shared`). */
  readonly shared?: Platform['shared']
  /** Names the last chats in the menu of the app's icon (`Platform.recents`). */
  readonly recents: Platform['recents']
}

/** The phone's machines, once the shell said which servers it keeps and the account stood still. */
const warn = (text: string) => consoleLog.warn(text)

/** Disposes session-scoped phone listeners when the rendered window unmounts. */
function Owned(props: { readonly dispose: () => void; readonly children: ReactNode }) {
  useEffect(() => () => props.dispose(), [props.dispose])
  return props.children
}

function setupPhoneAccount(
  deps: PhoneDeps,
  kept: ReturnType<typeof keptStore>,
  machines: Machines,
  onSignOut: () => void,
) {
  let refreshComputers: (() => void) | null = null
  const account =
    deps.returns === null
      ? null
      : appAccount({
          config: APP_ACCOUNT,
          browse: deps.browse,
          returns: deps.returns,
          store: kept,
          refreshed: () => {
            const now = scope()
            if (now !== null) machines.tokenRefreshed(now)
            refreshComputers?.()
          },
          warn,
          name: 'Localix Code on a phone',
          platform: 'android',
        })
  const scope = () => account?.opened()?.session.scope ?? null
  let activeScope = scope()
  account?.subscribe(() => {
    const now = scope()
    if (now !== null) activeScope = now
    else if (activeScope !== null && account.gate.view().at === 'sign_in') {
      const gone = activeScope
      activeScope = null
      refreshComputers = null
      onSignOut()
      void machines.signedOut(gone)
    }
  })
  followWake(
    window,
    () =>
      void account
        ?.opened()
        ?.session.refreshIfStale?.()
        .catch(() => undefined),
  )
  return {
    account,
    scope,
    setRefresh: (fn: (() => void) | null) => {
      refreshComputers = fn
    },
  }
}

export async function phoneWindow(deps: PhoneDeps): Promise<ReactNode> {
  const servers = createPhoneHost(deps.servers)
  await servers.load()
  servers.onOpen(({ url }) => void deps.browse(url).catch((error) => warn(`${url}: ${error}`)))
  feelInstalls(servers)
  const kept = keptStore(await deps.kept.read(), deps.kept, warn)
  const machines = new Machines()
  let stopBuilt: (() => void) | null = null
  const icon = iconMenu(deps)
  const dropBuilt = () => {
    const stop = stopBuilt
    stopBuilt = null
    stop?.()
  }
  const { account, scope, setRefresh } = setupPhoneAccount(deps, kept, machines, () => {
    dropBuilt()
    icon.clear()
  })
  followNetwork(window, machines)
  followDoubt(window, machines)
  const build = async (): Promise<ReactNode> => {
    dropBuilt()
    const cleanups: (() => void)[] = []
    let disposed = false
    const dispose = () => {
      if (disposed) return
      disposed = true
      for (const stop of cleanups.splice(0)) stop()
      if (stopBuilt === dispose) stopBuilt = null
    }
    stopBuilt = dispose
    const opened = account?.opened() ?? null
    const computers =
      opened === null
        ? null
        : phoneComputers(opened, {
            wake: (again) => void cleanups.push(followWake(window, again)),
            hidden: (stop) => void cleanups.push(followHidden(window, stop)),
            shown: () => pageShown(window),
          })
    if (computers !== null) cleanups.push(computers.stop)
    setRefresh(computers ? () => void computers.refresh() : null)
    const reaches: Reaches = { servers, account, computers }
    const list = machinesNow(reaches)
    const run = firstRun({
      phone: servers.snapshot().servers,
      account: account?.opened()?.computers.length ?? 0,
      storage: localStorage,
    })
    if (list.length === 0) icon.clear()
    const shown = firstShown(run, reaches)
    if (shown !== null) return <Owned dispose={dispose}>{shown}</Owned>
    const settings = await appSettings({
      shell: deps.servers,
      browse: deps.browse,
      haptics: deps.haptics,
    })
    if (disposed) {
      settings.dispose()
      return null
    }
    cleanups.push(settings.dispose)
    const node =
      run.kind === 'none' || list.length === 0 ? (
        <PhoneNoMachine reaches={reaches} parts={noneParts(account)} app={settings.app} />
      ) : (
        <LivePhoneMachine
          reaches={reaches}
          hub={{ machines, scope: scope() }}
          app={settings.app}
          cues={deps.cues}
          notices={deps.notices}
          shared={deps.shared}
          icon={icon}
        />
      )
    return <Owned dispose={dispose}>{node}</Owned>
  }
  return account === null ? build() : phoneSignIn(account, build)
}

/** Sign-in first, with Not Now: the phone's own servers need no account (TERM-162). */
const phoneSignIn = (account: PageAccount, build: () => Promise<ReactNode>) => (
  <SignInFirst
    account={account}
    self="this phone"
    open={build}
    later={{ kept: signInLater(localStorage), window: build }}
  />
)
