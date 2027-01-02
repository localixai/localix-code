/**
 * The small window over other apps, put together: an ordinary client of this computer's localixd
 * with a store of its own (`machine-window.ts`), its chats Localix Code's, and the ui's own page.
 */
import {
  chatsShown,
  chipText,
  followDraftWay,
  mountSpot,
  pageChannel,
  SpotTalk,
} from '@localix-code/ui'

import { machineWindow } from '../machine-window.ts'
import type { Reaching } from '../platform/port.ts'
import { Hand } from '../platform/tauri-hand.ts'
import type { SpotShell } from '../platform/tauri-spot.ts'
import { DRAFTS, tellsShown } from './spot-shown.ts'

/** Which chat stands here, and what is half written, is kept by nothing: it ends with the page. */
function ownStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  }
}

export function startSpot(root: HTMLElement, shell: SpotShell, connect: Reaching): () => void {
  const machine = machineWindow({
    // Each session names its own folder: the window has no project.
    at: { id: 'this', name: 'This Mac', folder: '', kept: 'lx-spot', closed: true },
    connect,
    acts: null,
    quiet: true,
    storage: ownStorage(),
    instead: { served: 'elsewhere', view: chipText },
  })
  const talk = new SpotTalk(machine.store, shell)
  const told = tellsShown(() => chatsShown(machine.store.snapshot().view, talk.state()))
  const follows = [machine.store.subscribe(told.shows), talk.subscribe(told.shows)]
  const words = pageChannel(DRAFTS)
  const alone = followDraftWay(machine.store.host, words, { from: 'small', chat: talk.chatNow })
  const points = shell.points(new Hand(document).moves)
  const unmount = mountSpot(root, { store: machine.store, talk, port: shell })
  return () => {
    for (const unfollow of follows) unfollow()
    alone()
    points()
    words.close()
    told.stop()
    unmount()
    talk.stop()
    machine.dispose()
    void machine.host.close()
  }
}
