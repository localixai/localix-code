/**
 * The Web's page as the app builds it (TERM-120): the shared ui in the Tauri shell (`src-tauri`)
 * or a browser, with what its platform gives it started first (`src/host/platform/`). It reaches
 * no rig: its machines are this computer's, the phone's own, the account's and one given by
 * hand, as each stage brings them.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import '../src/styles/tailwind.css'
// oxlint-disable-next-line import/no-unassigned-import
import '../src/styles/face.css'

import { applyPreferences, followOtherWindows } from '@localix-code/ui'
import { consoleLog } from '@localix-code/runtime'
import type { ReactNode } from 'react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { APP_ACCOUNT } from '../src/host/account-place.ts'
import { appAccount, MAC_PAGE } from '../src/host/app-account.ts'
import { followDoubt, followNetwork, followWake } from '../src/host/lifecycle.ts'
import { Machines } from '../src/host/machines.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { startErrors } from '../src/host/page-errors.ts'
import { browseOf, currentPlatform, startPlatform } from '../src/host/platform/index.ts'
import { signInLater } from '../src/host/sign-in-later.ts'
import { SignInFirst } from './account-steps.tsx'
import { NoMachine, noneParts } from './no-machine.tsx'
import { browserWindow } from './this-computer.tsx'
import { phoneWindow } from './phone.tsx'
import { thisComputerWindow } from './this-computer-window.tsx'

const element = (): HTMLElement => {
  const found = document.getElementById('root')
  if (found === null) throw new Error('the page has no root')
  return found
}

// First, so an error of anything after reaches Sentry where the build names a project.
startErrors()
applyPreferences()
followOtherWindows()
const platform = currentPlatform()
const started = startPlatform(platform)
const root = createRoot(element())
const show = (window: ReactNode) => root.render(<StrictMode>{window}</StrictMode>)
/** The window with no machine yet, when the platform's own machines could not be read. */
const fallBack = (what: string) => (error: unknown) => {
  consoleLog.warn(`${what}: ${String(error)}`)
  show(<NoMachine parts={noneParts(null)} ways={<p className="lx-quiet">No Computers</p>} />)
}
/** The account the Mac app signs in to itself, by its own scheme; none where the shell hears no
 *  address the app is opened by. */
function macAccount(on: typeof platform): PageAccount | null {
  const { returns } = on
  if (returns === null) return null
  return appAccount({
    config: APP_ACCOUNT,
    browse,
    returns,
    // The app's own storage, which no site shares: the session outlives a restart.
    store: localStorage,
    refreshed: () => undefined,
    warn: (text) => consoleLog.warn(text),
    ...MAC_PAGE,
  })
}

/** Opens an address in the person's own browser: an agent's sign-in, the account's. */
const browse = browseOf(platform)
// This computer's own localixd, where the shell reaches it; the servers this phone runs, where
// it runs them (with the account's and other machines); in a browser, this computer's localixd
// on its loopback port, paired by a code (`this-computer.tsx`).
if (platform.thisMachine !== null) {
  // Signed in first (TERM-122); then the Mac's window. Wire wake/network/shell-wake to every
  // local and remote-through-Mac daemon host so minimizing or sleeping recovers immediately.
  const machine = platform.thisMachine
  const machines = new Machines()
  const account = macAccount(platform)
  if (account !== null) {
    const refreshIfStale = () =>
      void account
        .opened()
        ?.session.refreshIfStale?.()
        .catch(() => undefined)
    followWake(window, refreshIfStale)
    platform.wake?.(refreshIfStale)
  }
  followNetwork(window, machines)
  followDoubt(window, machines)
  platform.wake?.(() => machines.wake())
  if (account === null)
    thisComputerWindow(platform, { machine, machines }).then(show, fallBack("this Mac's window"))
  else
    show(
      <SignInFirst
        account={account}
        self="this Mac"
        // Not Now: this Mac's own localixd needs no account (TERM-162).
        later={{
          kept: signInLater(localStorage),
          window: () => thisComputerWindow(platform, { machine, machines }),
        }}
        open={() => thisComputerWindow(platform, { machine, machines, signed: account })}
        // Its own localixd needs no relay: the window opens once the person is signed in.
        signedIn={() => thisComputerWindow(platform, { machine, machines, signed: account })}
      />,
    )
} else if (platform.servers !== null && platform.kept !== null)
  phoneWindow({
    servers: platform.servers,
    kept: platform.kept,
    browse,
    returns: platform.returns,
    haptics: platform.haptics !== null,
    cues: started.cues,
    notices: platform.notices,
    shared: platform.shared,
    recents: platform.recents,
  }).then(show, fallBack("this phone's machines"))
else browserWindow(platform).then(show, fallBack('this computer'))
