/**
 * The app's shell as a platform: each field there when the shell says it has the capability
 * (`shell.ts`). The hand's touches through the window's bridge or the haptics plugin, links
 * through the opener, Android's Back, the ground under the system's bars, the page laid out
 * again on resume, the app's own updates by the shell's commands, web pages inside the window.
 */
import { consoleLog } from '@localix-code/runtime'
import type { AnywhereKeyId, NoticeTeller, OnDisk } from '@localix-code/ui'
import { askAboutLink, eventFired, openInside } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'

import type { Platform, ShellCalls } from './port.ts'
import type { ShellCapability } from './shell.ts'
import { watchBackKey } from './tauri-back.ts'
import { thisMachineHome, thisMachineTransport } from './tauri-machine.ts'
import { tauriComputerFiles } from './tauri-drops.ts'
import { createTauriFileSaver } from './tauri-downloads.ts'
import { tauriLoopback } from './tauri-loopback.ts'
import { tauriKept } from './tauri-kept.ts'
import { tauriKeeper } from './tauri-keeper.ts'
import { tauriNotices } from './tauri-notices.ts'
import { followMenuBar } from './tauri-menu.ts'
import { tauriRecents } from './tauri-recents.ts'
import { tauriShared } from './tauri-shared.ts'
import { tauriReturns } from './tauri-returns.ts'
import { tauriHands } from './tauri-hands.ts'
import type { Told } from './tauri-pages.ts'
import { tauriPages } from './tauri-pages.ts'
import { openedBy } from './opened-by.ts'
import { hearUntil } from './tauri-hear.ts'
import { watchResume } from './tauri-ground.ts'
import { playTouch } from './tauri-haptics.ts'
import { windowKeys, windowLight } from './window-bridge.ts'
import { followTitle, openAppWindow } from './tauri-windows.ts'
import type { SpotShell } from './tauri-spot.ts'
import { tauriSpot } from './tauri-spot.ts'
import { tauriMicrophone } from './tauri-microphone.ts'
import { tauriSmallWindow } from './tauri-small.ts'
import { readText } from '@tauri-apps/plugin-clipboard-manager'

const warn = (text: string) => consoleLog.warn(text)

/** Whether the window is currently opaque (Glass Off / Reduce Transparency / Increase Contrast). */
function isSolidWindow(): boolean {
  if (typeof document === 'undefined') return false
  const { dataset } = document.documentElement
  return (
    dataset['level'] === 'off' ||
    dataset['reduced'] !== undefined ||
    dataset['contrast'] !== undefined ||
    dataset['full'] !== undefined
  )
}

/** The window's material under a light page or a dark one, and whether its appearance is the
 *  system's (`src-tauri`, macOS's `look`). */
const lookWindow = (light: boolean, follows: boolean): void =>
  void invoke('look', { light, follows, solid: isSolidWindow() }).catch((error: unknown) =>
    warn(`the window's look: ${String(error)}`),
  )

/** The chord of a key that works in any app, taken from the system by the shell (macOS's
 *  `anywhere`), or given back. */
const anywhereKey = (id: AnywhereKeyId, keys: string | null): Promise<unknown> =>
  invoke('anywhere', { id, keys }).catch((error: unknown) => {
    warn(`the key of any app ${id}: ${String(error)}`)
    throw error
  })

/** The system's notices, told by the shell's `command`; what the agents do by `work`, if any. */
const followNotices = (command: string, work: string | null): NoticeTeller =>
  tauriNotices({
    tell: (now) => invoke(command, { now }),
    work: work === null ? null : (now) => invoke(work, { now }),
    listen: (name, heard) =>
      getCurrentWebviewWindow().listen<unknown>(name, ({ payload }) => heard(payload)),
    fired: eventFired,
    warn,
  })

/** This computer's files shown in the Finder and opened in their own app, through the opener. */
const onDisk: OnDisk = {
  reveal: (path) =>
    void revealItemInDir(path).catch((error: unknown) => warn(`Show in Finder: ${String(error)}`)),
  open: (path) =>
    void invoke('open_safe_path', { path }).catch((error: unknown) =>
      warn(`Open in Default App: ${String(error)}`),
    ),
  // The macOS shell's `pick_folder`: the system's open panel, folders only.
  chooseFolder: (message) => invoke<string | null>('pick_folder', { title: message }),
}

/** The phone plugin's commands, each allowed by the plugin's permissions. */
const PHONE = 'plugin:localix-phone|'

/** The servers plugin's commands, as the phone plugin's are. */
const SERVERS = 'plugin:localix-servers|'

/** The shell's commands whose names start with `prefix` (none: its own), and its events, each
 *  payload handed on as it came, to be read at the edge. */
const shellCalls = (prefix: string): ShellCalls => ({
  invoke: (command, args) => invoke(`${prefix}${command}`, args),
  listen: async (event, heard) => listen(event, ({ payload }) => heard(payload)),
})

/** What the page of the card over other apps has of the shell, and all it has: that window is no
 *  window of the app's, and starts nothing else (`app/card.tsx`). */
export const shellSpot = (): SpotShell => tauriSpot(shellCalls(''), warn)

/** The in-app browser over the shell's commands; this window hears its own pages' events. */
const shellPages = (cuts: boolean) =>
  tauriPages({
    invoke: (command, args) => invoke(command, args),
    listen: (heard) =>
      void getCurrentWebviewWindow()
        .listen<Told>('page', ({ payload }) => heard(payload))
        .catch((error: unknown) => warn(`the window's pages: ${String(error)}`)),
    openTab: (url, by) => {
      if (openedBy(by, url)) return
      const inside = openInside()
      if (inside === null) warn('a page asked for a window, and no workspace takes it')
      else inside(url)
    },
    askTab: (url) => askAboutLink(url, null),
    warn,
    keys: windowKeys,
    cuts,
  })

/** The probe in the window's pages over the shell's commands: its source the hands' own build,
 *  taken once it is first needed (`probeBuild` in the page's Vite configs). */
const shellProbes = () =>
  tauriHands({
    invoke: (command, args) => invoke(command, args),
    listen: (heard) =>
      void getCurrentWebviewWindow()
        .listen<{ readonly kind: string }>('page', ({ payload }) => heard(payload))
        .catch((error: unknown) =>
          warn(`the agent's hands in the window's pages: ${String(error)}`),
        ),
    probe: () =>
      import('virtual:localix-hands-probe').then((module: { default: string }) => module.default),
  })

/** Follows shell-level wake/reopen events emitted by the native desktop shell (`shell://wake`). */
const watchShellWake = (heard: () => void): (() => void) =>
  hearUntil<void>(
    (hear) => listen('shell://wake', () => hear()),
    heard,
    (error) => warn(`shell wake: ${String(error)}`),
  )

function shellNotices(has: (one: ShellCapability) => boolean) {
  if (!has('notices')) return null
  return has('on-disk')
    ? followNotices('notices', null)
    : followNotices(`${PHONE}notices`, `${PHONE}working`)
}

const shellRecents = (has: (one: ShellCapability) => boolean) =>
  has('recents') ? tauriRecents(has('menu-bar')) : null

function shellSaver(has: (one: ShellCapability) => boolean) {
  if (!has('downloads')) return null
  const local = has('on-disk')
  return createTauriFileSaver({
    prefix: local ? '' : PHONE,
    canReveal: local,
    canShare: !local,
    warn,
  })
}

/** The platform the shell's `capabilities` make. */
export function tauriPlatform(capabilities: ReadonlySet<ShellCapability>): Platform {
  const has = (one: ShellCapability) => capabilities.has(one)
  /** `value` where the shell has `one`, else null. */
  const given = <T>(one: ShellCapability, value: T): T | null => (has(one) ? value : null)
  return {
    haptics: has('haptics') ? (touch) => playTouch(touch, has('window-feel'), warn) : null,
    clipboard: has('clipboard') ? () => readText() : null,
    links: has('links')
      ? {
          open: (url) => openUrl(url),
          copy: (text) => navigator.clipboard.writeText(text),
          log: warn,
          tabs: false,
        }
      : null,
    backKey: has('back-key') ? watchBackKey : null,
    ground: has('ground') ? windowLight : null,
    tellsHidden: () => has('this-machine'),
    resume: watchResume,
    wake: watchShellWake,
    look: has('window-look') ? lookWindow : null,
    thisMachine: has('this-machine')
      ? {
          connect: () => thisMachineTransport(null),
          home: thisMachineHome,
          other: (device: string) => thisMachineTransport(device),
        }
      : null,
    phone: has('phone') ? shellCalls(PHONE) : null,
    servers: given('servers', shellCalls(SERVERS)),
    keeper: has('keeper') ? tauriKeeper : null,
    menuBar: has('menu-bar') ? (keeper) => followMenuBar(keeper, warn) : null,
    anywhereKey: given('anywhere-key', anywhereKey),
    small: given('small', tauriSmallWindow(shellCalls(''), warn)),
    microphone: given('microphone', tauriMicrophone(shellCalls(''), warn)),
    computerFiles: given('computer-files', tauriComputerFiles),
    returns: given('returns', tauriReturns),
    kept: given('kept', tauriKept),
    notices: shellNotices(has),
    shared: given('shared', tauriShared),
    recents: shellRecents(has),
    onDisk: given('on-disk', onDisk),
    updates: given('updates', shellCalls('')),
    newWindow: has('windows') ? (carry) => openAppWindow(carry, warn) : null,
    followTitle: has('windows') ? () => followTitle(warn) : null,
    pages: has('pages') ? shellPages(has('page-cut')) : null,
    loopback: given('loopback', tauriLoopback(warn)),
    // The agent's hands in those pages are a capability of their own: a shell whose pages carry no
    // probe (Android's) names `pages` alone, and the window tool offers no hands there.
    pageProbes: has('page-hands') ? shellProbes() : null,
    saveFile: shellSaver(has),
  }
}
