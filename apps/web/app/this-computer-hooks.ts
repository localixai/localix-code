/**
 * Effect hooks for `LiveComputerWindow`: subscriptions to the daemon's signed-in account,
 * other machines list, native notifications, and app deep links with clean effect teardowns.
 */
import type { Intent } from '@localix-code/contracts'
import type { PageClient } from '@localix-code/runtime'
import { consoleLog } from '@localix-code/runtime'
import type { PageStore } from '@localix-code/ui'
import {
  followEvents,
  followOpenNow,
  followRecents,
  followDraftWay,
  followCallWay,
  followSmallWindowWay,
  pageChannel,
  routeChat,
  goTo,
  routeNow,
} from '@localix-code/ui'
import { useEffect, useRef, useState } from 'react'

import { followAppLinks } from '../src/host/app-links.ts'
import type { machineLocation } from '../src/host/machine-location.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import { browseOf } from '../src/host/platform/index.ts'
import { DRAFTS, smallWindowShows } from '../src/host/spot/spot-shown.ts'
import type { Platform, ThisMachine } from '../src/host/platform/port.ts'
import { windowOf } from '../src/host/window-place.ts'
import { followOthers } from './this-computer-list.tsx'
import type { OtherAccount } from './this-machine-account.tsx'
import { daemonFollower } from './this-machine-account.tsx'

export function useSignedFollower(
  signed: PageAccount | undefined,
  store: PageStore | null,
  act: ((intent: Intent) => void) | null,
  platform: Platform,
): OtherAccount | null {
  const [follower, setFollower] = useState<OtherAccount | null>(null)
  useEffect(() => {
    if (signed === undefined || store === null || act === null) {
      setFollower(null)
      return undefined
    }
    const browse = browseOf(platform)
    const open = (url: string) =>
      void browse(url).catch((error: unknown) => consoleLog.warn(`${url}: ${String(error)}`))
    const next = daemonFollower({
      store,
      page: () => signed.view().email ?? null,
      asked: signed.asked,
      act,
      open,
    })
    setFollower(next)
    return () => next.stop()
  }, [signed, store, act, platform])
  return follower
}

export function useOthersFollower(
  enabled: boolean,
  store: PageStore | null,
  request: PageClient['request'] | null,
): (() => Promise<void>) | undefined {
  const [refresh, setRefresh] = useState<(() => Promise<void>) | undefined>(undefined)
  useEffect(() => {
    if (!enabled || store === null || request === null) {
      setRefresh(undefined)
      return undefined
    }
    const followed = followOthers(store, request)
    setRefresh(() => followed.refresh)
    return () => followed.stop()
  }, [enabled, store, request])
  return refresh
}

export function useWindowSubscriptions(
  platform: Platform,
  machine: ThisMachine | null,
  store: PageStore | null,
  {
    here,
    located,
  }: {
    /** The window is on this computer, whose folders and models the shell knows. */
    readonly here: boolean
    /** The project it shows, and the way to another; null, there is no window yet. */
    readonly located: Pick<ReturnType<typeof machineLocation>, 'at' | 'openProject'> | null
  },
): void {
  const shows = useRef(located)
  useEffect(() => {
    shows.current = located
  })
  const linksFollowed = useRef(false)
  useEffect(() => {
    if (platform.notices === null || store === null) return undefined
    const elsewhere = here && platform.small !== null ? smallWindowShows() : undefined
    return followEvents(store, platform.notices, { elsewhere })
  }, [platform, store, here])
  useEffect(() => {
    if (platform.recents === null || store === null) return undefined
    return followRecents(store, platform.recents)
  }, [platform.recents, store])
  // The small window: the chat that is open here is the one it goes on with, and the person comes back with.
  useEffect(() => {
    const { small } = platform
    if (small === null || store === null) return undefined
    const stops = [
      followOpenNow(store, here, small.now),
      followSmallWindowWay(store, small, {
        goes: (chat, folder) => {
          const { at, openProject } = shows.current ?? {}
          const isHere = at === undefined || at.closed || folder === '' || folder === at.folder
          if (isHere) goTo({ ...routeNow(), chat, settings: null }, 'step')
          else openProject?.(folder, chat ?? undefined)
        },
      }),
    ]
    if (!here) return () => stops.forEach((stop) => stop())
    const words = pageChannel(DRAFTS)
    const chat = () => routeChat(store.snapshot().route)
    const alone = followDraftWay(store.host, words, { from: 'code', chat })
    const calls = followCallWay(store)
    return () => {
      for (const stop of [...stops, alone, calls]) stop()
      words.close()
    }
  }, [platform, store, here])
  useEffect(() => {
    if (linksFollowed.current || machine === null || platform.returns === null) return
    if (windowOf(location.search) !== null) return
    linksFollowed.current = true
    followAppLinks(platform.returns, {
      settings: (settings) => goTo({ ...routeNow(), settings }, 'step'),
    })
  }, [platform, machine])
}
