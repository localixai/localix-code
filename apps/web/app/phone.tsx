/**
 * The phone app's window (TERM-120, TERM-182, Android): one line from a first start to a chat that
 * answers. Sign-in comes first, as in a browser, with Not Now, since the phone may run a server of its
 * own that needs no account. Then the computers there are, this phone's servers and the account's, as
 * one list: with none, the start (`phone-start.tsx`) asks which agent, brings it in with a server of
 * the phone's own and signs the person in to it, all of it the whole screen; and the window opens on
 * the chat (`phone-machine.tsx`). Which of these is in front is read from what there is
 * (`phone/screen.ts`) and the little a start keeps (`phone/start.ts`). A token is asked at each connection and never
 * kept by the page.
 */
import {
  consoleLog,
  followHidden,
  followPresence,
  followReturns,
  pageShown,
} from '@localix-code/runtime'
import type { PhonePhase } from '@localix-code/contracts'
import type { AppSettings, PageStore, NoticeTeller } from '@localix-code/ui'
import { cueOf, feelTouch } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect, useState, useSyncExternalStore } from 'react'

import type { Opened } from '../src/host/account-gate.ts'
import { appAccount } from '../src/host/app-account.ts'
import { ACCOUNT } from '../src/host/account-place.ts'
import type { KeptShell } from '../src/host/phone/kept.ts'
import type { Platform, ShellCalls } from '../src/host/platform/port.ts'
import { keptStore } from '../src/host/phone/kept.ts'
import { phoneComputers } from '../src/host/phone/computers.ts'
import type { Asked } from '../src/host/phone/screen.ts'
import { askedFirst, screenOf } from '../src/host/phone/screen.ts'
import type { Start } from '../src/host/phone/start.ts'
import { keepStart, keptStart } from '../src/host/phone/start.ts'
import type { PhoneHost } from '../src/host/phone/servers.ts'
import { phoneHost } from '../src/host/phone/servers.ts'
import { openMachine } from '../src/host/machine-location.ts'
import type { Hub } from '../src/host/machines.ts'
import { signInLater } from '../src/host/sign-in-later.ts'
import { Machines } from '../src/host/machines.ts'
import { appSettings } from './app-settings.ts'
import { SignInFirst } from './account-steps.tsx'
import { LivePhoneMachine } from './phone-machine.tsx'
import type { IconMenu } from './phone-icon.ts'
import { iconMenu } from './phone-icon.ts'
import type { Reaches } from './phone-reach.ts'
import { OrComputer, PhoneRepair } from './phone-servers.tsx'
import { LivePhoneStart } from './phone-start.tsx'
import { useWarmWindows } from './warm-windows.ts'

/** What the phone's platform gives its machines. */
export interface PhoneDeps {
  readonly shell: ShellCalls
  /** The shell's servers plugin: the servers this phone runs for itself. */
  readonly servers: ShellCalls
  /** The app's few secrets, kept by the shell outside the page's storage. */
  readonly kept: KeptShell
  /** Opens an address in the phone's own browser: an agent's sign-in or the account's. */
  readonly browse: (url: string) => Promise<void>
  /** The addresses the app is opened by: how the account's sign-in comes back. */
  readonly returns: (heard: (url: string) => void) => void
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

const warn = (text: string) => consoleLog.warn(text)

/** A server that came to run, or failed to, is felt in the hand; the one a start is making is a part
 *  of it, felt there (`first-run/agent-coming.tsx`), so "done" is said once. */
function feelServers(servers: PhoneHost): void {
  const seen = new Map<string, PhonePhase>()
  servers.subscribe(() => {
    const made = keptStart(localStorage)?.server
    for (const { id, phase } of servers.snapshot()) {
      const cue = cueOf(seen.get(id), phase)
      seen.set(id, phase)
      if (cue !== null && id !== made) feelTouch(cue)
    }
  })
}

const none = () => () => undefined

/** The app past its sign-in: one of its screens at a time, by what there is (`phone/screen.ts`). */
function PhoneApp(props: {
  readonly reaches: Reaches
  readonly hub: Hub
  readonly app: AppSettings
  readonly icon: IconMenu
  readonly deps: PhoneDeps
}) {
  const { reaches, app, icon, deps } = props
  const { servers, computers, account } = reaches
  const own = useSyncExternalStore(servers.subscribe, servers.snapshot)
  const far = useSyncExternalStore(computers?.subscribe ?? none, () => computers?.now().length ?? 0)
  const [asked, ask] = useState<Asked>(() => askedFirst(own, keptStart(localStorage)))
  // One pool of windows for the start and the window it leads to: the connection the start made on
  // its server is the one the chat opens on.
  const windows = useWarmWindows()
  const screen = screenOf(own, far, asked)
  const start = (next: Start | null): void => {
    keepStart(localStorage, next)
    ask({ start: next, repairing: null })
  }
  const repairing = (id: string): void => ask({ start: null, repairing: id })
  if (screen.at === 'start')
    return (
      <div className="lx-ground lx-viewport">
        <LivePhoneStart
          reaches={reaches}
          hub={props.hub}
          windows={windows}
          server={screen.server}
          agent={asked.start?.agent ?? null}
          keep={start}
          computer={<OrComputer account={account} />}
          // Out of the first start is the way in; out of another server, the window there is.
          back={
            screen.first
              ? account.opened() === null
                ? () => account.ask()
                : undefined
              : () => start(null)
          }
          done={(id) => {
            openMachine(id)
            start(null)
          }}
        />
      </div>
    )
  if (screen.at === 'repair')
    return (
      <div className="lx-ground lx-viewport">
        <PhoneRepair
          servers={servers}
          server={screen.server}
          open={() => {
            openMachine(screen.server.id)
            start(null)
          }}
        />
      </div>
    )
  return (
    <LivePhoneMachine
      reaches={reaches}
      hub={props.hub}
      windows={windows}
      moves={{ repairing, another: () => start({ server: null, agent: null }) }}
      app={app}
      cues={deps.cues}
      notices={deps.notices}
      shared={deps.shared}
      icon={icon}
    />
  )
}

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
  const account = appAccount({
    config: ACCOUNT,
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
  const scope = () => account.opened()?.session.scope ?? null
  let activeScope = scope()
  account.subscribe(() => {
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
  followReturns(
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

/** The phone's window, once the shell gave the page's secrets and the account stood still. */
export async function phoneWindow(deps: PhoneDeps): Promise<ReactNode> {
  const [secrets, servers] = await Promise.all([
    deps.kept.read(),
    phoneHost(
      deps.servers,
      (url) => void deps.browse(url).catch((error: unknown) => warn(`${url}: ${String(error)}`)),
    ),
  ])
  feelServers(servers)
  const kept = keptStore(secrets, deps.kept, warn)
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
  followPresence(window, (moment) => machines.presence(moment))
  /** The app past the sign-in: on the account, or without it while it is put off. */
  const build = async (opened: Opened | null): Promise<ReactNode> => {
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
    const computers =
      opened === null
        ? null
        : phoneComputers(opened, {
            wake: (again) => void cleanups.push(followReturns(window, again)),
            hidden: (stop) => void cleanups.push(followHidden(window, stop)),
            shown: () => pageShown(window),
          })
    if (computers !== null) cleanups.push(computers.stop)
    setRefresh(computers === null ? null : () => void computers.refresh())
    if ((opened?.computers.length ?? 0) === 0 && servers.snapshot().length === 0) icon.clear()
    const settings = await appSettings({
      shell: deps.shell,
      browse: deps.browse,
      haptics: deps.haptics,
    })
    if (disposed) {
      settings.dispose()
      return null
    }
    cleanups.push(settings.dispose)
    return (
      <Owned dispose={dispose}>
        <PhoneApp
          reaches={{ servers, account, computers }}
          hub={{ machines, scope: scope() }}
          app={settings.app}
          icon={icon}
          deps={deps}
        />
      </Owned>
    )
  }
  return (
    <SignInFirst
      account={account}
      self="this phone"
      open={build}
      // Not Now: the phone's own server needs no account (TERM-162).
      later={{ kept: signInLater(localStorage), window: () => build(null) }}
    />
  )
}
