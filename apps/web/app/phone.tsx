/**
 * The phone app's window (TERM-120, Android): the computers of the person's Localix Account, as one
 * list, each reached through the relay as every host reaches one. Sign-in comes first, as in a
 * browser: the phone runs no machine of its own (a person who wants their agents on the phone runs
 * localixd in Termux, and it is a computer of the account like any other). An account with no
 * computer opens the window with none, its new chat Add Your Computer; with one, the window the Web
 * shows for one (`phone-machine.tsx`). A machine's token is asked at each connection and never kept
 * by the page.
 */
import { consoleLog } from '@localix-code/runtime'
import type { PageStore, NoticeTeller } from '@localix-code/ui'
import type { ReactNode } from 'react'
import { useEffect } from 'react'

import type { Opened } from '../src/host/account-gate.ts'
import { appAccount } from '../src/host/app-account.ts'
import { ACCOUNT } from '../src/host/account-place.ts'
import type { KeptShell } from '../src/host/phone/kept.ts'
import type { Platform, ShellCalls } from '../src/host/platform/port.ts'
import { keptStore } from '../src/host/phone/kept.ts'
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
import { SignInFirst } from './account-steps.tsx'
import { LivePhoneMachine } from './phone-machine.tsx'
import { noneParts } from './no-machine.tsx'
import { NoComputerYet } from './no-computer-yet.tsx'
import { iconMenu } from './phone-icon.ts'

/** What the phone's platform gives its machines. */
export interface PhoneDeps {
  readonly shell: ShellCalls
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

/** The phone's window, once the shell gave the page's secrets and the account stood still. */
export async function phoneWindow(deps: PhoneDeps): Promise<ReactNode> {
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
  const build = async (opened: Opened): Promise<ReactNode> => {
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
    const computers = phoneComputers(opened, {
      wake: (again) => void cleanups.push(followWake(window, again)),
      hidden: (stop) => void cleanups.push(followHidden(window, stop)),
      shown: () => pageShown(window),
    })
    cleanups.push(computers.stop)
    setRefresh(() => void computers.refresh())
    const none = opened.computers.length === 0
    if (none) icon.clear()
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
    const node = none ? (
      <NoComputerYet
        parts={noneParts(account)}
        opened={opened}
        installed={false}
        app={settings.app}
      />
    ) : (
      <LivePhoneMachine
        reaches={{ account, computers }}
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
  return <SignInFirst account={account} self="this phone" open={build} />
}
