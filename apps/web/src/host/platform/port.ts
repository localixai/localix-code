/**
 * The page's one port to where it runs (TERM-120): each capability a field, null where the
 * platform has none, so the page shows only what is there and never asks which system it is on
 * (LS-TYPE-3). Two implementations: the browser's (`browser.ts`) and the app shell's (`tauri.ts`),
 * whose fields follow the capabilities the shell says it has (`shell.ts`).
 */
import type { StreamSource } from '@localix-code/runtime'
import type { relayTransport } from '@localix-code/transport-relay'
import type {
  AnywhereKeyId,
  ComputerFiles,
  FileSaver,
  HandTouch,
  Keeper,
  LinkActions,
  NoticeTeller,
  OnDisk,
  RecentChat,
  SharedIn,
  WebPages,
  MicrophonePort,
  SmallWindowPort,
} from '@localix-code/ui'
import type { Carry } from '@localix-code/ui'

import type { Notice, Picture } from '@localix-code/hands'
import type { Loopback } from '../far-ports.ts'
import type { KeptShell } from '../phone/kept.ts'

/** The shell's commands and events as a part of the page calls them (the phone's own, the
 *  app's updates); a fake in a test. */
export interface ShellCalls {
  readonly invoke: (command: string, args?: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly listen: (event: string, heard: (payload: unknown) => void) => Promise<() => void>
}

export interface Platform {
  /** Plays the hand's touches; null where nothing can be felt. */
  readonly haptics: ((touch: HandTouch) => void) | null
  /** Reads the system clipboard's text by the app (Android: its WebView refuses the page's own
   *  read); null where the page reads it itself. */
  readonly clipboard: (() => Promise<string>) | null
  /** Links that leave the page: asked about and opened outside the app, or in another tab of the
   *  browser; null where the page leaves them as they are. */
  readonly links: LinkActions | null
  /** Takes the system's Back key for the page (Android); null where Back is the browser's. */
  readonly backKey: (() => void) | null
  /** Tells the window the page's ground under the system's bars; null where it has none. */
  readonly ground: ((light: boolean) => void) | null
  /** Lays the page out again as it comes back to the front. */
  readonly resume: () => void
  /** Hears shell-level system wake/reopen events (macOS sleep/Dock click); absent in a browser. */
  readonly wake?: (heard: () => void) => () => void
  /** Whether the page, out of sight, still tells the person what an agent asks, so its connections
   *  are kept for it: the app on a computer, and a computer's browser whose notices they allowed. A
   *  phone's app says itself when it keeps one (`NoticeTeller.working`). */
  readonly tellsHidden: () => boolean
  /** Tells the window's material whether the page is light (macOS: the dark or the light glass
   *  under it), and whether it `follows` the system's appearance; null where the window has no
   *  material. */
  readonly look: ((light: boolean, follows: boolean) => void) | null
  /** This computer's own localixd as one of the page's machines, reached by the shell (macOS);
   *  null where the page reaches machines only through the relay. */
  readonly thisMachine: ThisMachine | null
  /** What the shell's phone plugin answers (Android): the app's own update; null off a phone, whose
   *  window is its own (`app/phone.tsx`). */
  readonly phone: ShellCalls | null
  /** The servers the phone runs for itself, by the shell's servers plugin (Android,
   *  `src-tauri/plugins/servers`); null where a device runs none of its own. */
  readonly servers: ShellCalls | null
  /** The localixd this computer's app finds, installs and keeps up to date (macOS); null where the
   *  app keeps none, so its status item and Settings rows do not show. */
  readonly keeper: Keeper | null
  /** The app's menu bar, made from the page's shortcut table (macOS); null where there is none. */
  readonly menuBar: ((keeper: Keeper | null) => void) | null
  /** Takes a chord from the system for the shortcut `id` that works in any app (macOS), or gives
   *  its chord back with null; rejects where another app has it. Null where the page hears only its
   *  own keys. */
  readonly anywhereKey: ((id: AnywhereKeyId, keys: string | null) => Promise<unknown>) | null
  /** The small window over other apps, one more window of this app (macOS); null
   *  where the shell has none. */
  readonly small: SmallWindowPort | null
  /** The system's leave to hear the microphone (macOS); null where the browser asks for it by itself. */
  readonly microphone: MicrophonePort | null
  /** Files dropped from the computer with their real places (macOS); null where a drop brings
   *  only the browser's files. */
  readonly computerFiles: ComputerFiles | null
  /** Hears each address the app is opened by, the one it was opened by first (a sign-in coming
   *  back by the app's own scheme, macOS and Android); null where nothing opens the app by one. */
  readonly returns: ((heard: (url: string) => void) => void) | null
  /** The page's few secrets kept by the shell in the app's private files (an account's refresh
   *  token, Android); null where the page keeps its own. */
  readonly kept: KeptShell | null
  /** Says what waits for the person outside the window: the system's notices while they are in
   *  another app or tab (macOS, Android, browser), the answers given on them where the system
   *  draws buttons (macOS, Android), and the Dock/app badge count; null where nothing is said
   *  outside the page. */
  readonly notices: NoticeTeller | null
  /** Hears what other apps share into this one (Android's Share), what waited since before the
   *  page included, until stopped; null where nothing can be shared in. */
  readonly shared: ((heard: (shared: SharedIn) => void) => () => void) | null
  /** Names the project's last chats in the menu of the app's icon, after New Session (the Mac's
   *  Dock, a long press on Android); null where the page has no icon of its own. */
  readonly recents: ((now: readonly RecentChat[]) => void) | null
  /** Shows this computer's files in the Finder and opens them in their own app (macOS, where the
   *  localixd it reaches runs here); null where a path is not this computer's. */
  readonly onDisk: OnDisk | null
  /** The app's own updates by the shell's commands (macOS: looked for, made ready, finished by a
   *  restart); null where they come with another part (the phone's, with its servers) or not at
   *  all, so Settings shows none of them. */
  readonly updates: ShellCalls | null
  /** Opens another window of the page with a tab torn out of this one when `carry` names it
   *  (`window-place.ts`): the app's own window (macOS), a browser's window in a browser; null
   *  where the page has one window (a phone). */
  readonly newWindow: ((carry: Carry | null) => void) | null
  /** Keeps the window's own title to the page's (macOS: the Window menu lists the windows by
   *  it); null where the page's title is the window's already (a browser tab). */
  readonly followTitle: (() => void) | null
  /** Web pages shown inside the window, each a native view of its own over the page (macOS, the
   *  in-app browser, TERM-136); null where none can be, so a link opens outside. */
  readonly pages: WebPages | null
  /** This device's own loopback, listened on for a port of another computer (Android, TERM-165);
   *  null where the page cannot listen, so such an address is this device's alone. */
  readonly loopback: Loopback | null
  /** The probe in each of those pages, which the agents' hands act through (macOS, TERM-136);
   *  null where the window has no pages, so no agent acts in one. */
  readonly pageProbes: PageProbes | null
  /** Streams downloaded remote files straight to the device's Downloads folder (Android, macOS);
   *  null in a browser where Blob `<a download>` handles saving. */
  readonly saveFile: FileSaver | null
}

/** A picture of a page, as the hands' `shoot` gives it. */
export interface PageShot {
  readonly picture: Picture
  readonly width: number
  readonly height: number
}

/** An element's box in the page's viewport, in CSS pixels. */
interface BoxRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** The probe of each of the window's pages, as the agents' hands reach it (the Mac's shell:
 *  `tauri-hands.ts`). */
export interface PageProbes {
  /** The probe's answer to `name` in page `page`, or an `Error` that says why there is none. */
  readonly call: (page: string, name: string, args: unknown, ms?: number) => Promise<unknown>
  /** What page `page` told since it was last asked. */
  readonly told: (page: string) => readonly Notice[]
  /** A picture of page `page`, of `rect` in it when one is given. */
  readonly shoot: (page: string, rect: BoxRect | null) => Promise<PageShot>
  /** Ends every call and picture that waits on page `page`, each failing with `why`. */
  readonly stop: (page: string, why: string) => void
}

/** The SDK's transport, as the relay's is. */
export type Transport = ReturnType<typeof relayTransport>

/** The way to a machine: a new connection at each call, and the byte streams of those it made, where
 *  they carry any (a socket of the app's own does not). */
export interface Reaching {
  (): Promise<Transport>
  readonly streams?: StreamSource
}

/** This computer's localixd: a new connection each attempt, and the home its projects start in. */
export interface ThisMachine {
  readonly connect: () => Promise<Transport>
  readonly home: () => Promise<string | null>
  /** A new connection to another machine of the account through this one (the socket's
   *  `/acp?machine=<device>`, macOS); null where the page reaches only this one. */
  readonly other: ((device: string) => Promise<Transport>) | null
}
