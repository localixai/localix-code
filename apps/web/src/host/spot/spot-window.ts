/**
 * The small window over other apps, put together: an ordinary client of this computer's localixd
 * with a store of its own (`machine-window.ts`), its chats Localix Code's; the app each is asked in as
 * its chip's text; the tool `app` of every chat of this computer, done here (`app-line.ts`); and the ui's
 * own page.
 */
import {
  answerHandsAsk,
  chatsShown,
  followDraftWay,
  followHandsAsks,
  handsAsksNow,
  isSettings,
  mountSpot,
  pageChannel,
  SpotTalk,
} from '@localix-code/ui'

import { machineWindow } from '../machine-window.ts'
import type { Reaching } from '../platform/port.ts'
import type { SpotShell } from '../platform/tauri-spot.ts'
import type { AppUnder } from './app-known.ts'
import type { AppTool, Places } from './app-programs.ts'
import { appsDone, DRAFTS } from './app-line.ts'
import { pressNamed } from './app-named.ts'
import { withLeave } from './app-leave.ts'
import { appPrograms } from './app-programs.ts'
import { turnEnds } from './turn-ends.ts'

type Held = ReturnType<SpotTalk['places']['under']>[number]

/** Which chat stands here, and what is half written, is kept by nothing: it ends with the page. */
function ownStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  }
}

/** The most chats whose tools are kept. */
const TOOLED = 32

/** Each chat's own tool: what it has read of its app is known at its next call. The one that was called the longest ago goes first, and none that is at work. */
export function toolsBy(make: (chat: string) => AppTool): (chat: string) => AppTool {
  const made = new Map<string, AppTool>()
  const busy = new Set<string>()
  const kept = (chat: string): AppTool => {
    const tool = make(chat)
    return {
      ...tool,
      call: async (input) => {
        busy.add(chat)
        const came = await tool.call(input)
        if (came.goesOn !== true) busy.delete(chat)
        return came
      },
    }
  }
  return (chat) => {
    const tool = made.get(chat) ?? kept(chat)
    made.delete(chat)
    made.set(chat, tool)
    const idle = [...made.keys()].find((one) => one !== chat && !busy.has(one))
    if (made.size > TOOLED && idle !== undefined) made.delete(idle)
    return tool
  }
}

const underOf = ({ desk, app }: Held): AppUnder => ({
  desk,
  name: app.name,
  settings: isSettings(app),
})

export function startSpot(root: HTMLElement, shell: SpotShell, connect: Reaching): () => void {
  const places = (chat: string): Places => ({
    under: () => talk.places.under(chat).map(underOf),
    go: async (app) => underOf(await talk.places.go(chat, app)),
    moved: (desk) => talk.places.moved(chat, desk),
    ended: () => turnEnds(() => machine.store.snapshot().view, chat),
    wrote: () =>
      machine.store.snapshot().view.sessions.find(({ id }) => id === chat)?.orderAt ?? null,
  })
  /** Where the person is not at the talk, its agent takes neither their keys nor what is in front, but
   *  for what they have just said yes to. */
  const minding = (chat: string): SpotShell => ({
    ...shell,
    ask: (desk, what, args) =>
      shell.ask(desk, what, { quiet: !talk.isOpen(chat), agent: true, ...args }),
  })
  const machine = machineWindow({
    // Each session names its own folder: the window has no project.
    at: { id: 'this', name: 'This Mac', folder: '', kept: 'lx-spot', closed: true },
    connect,
    acts: null,
    quiet: true,
    storage: ownStorage(),
    instead: { served: 'elsewhere', view: (at) => talk.view(at) },
  })
  const talk = new SpotTalk(machine.store, { ...shell, press: pressNamed(shell) })
  const toolOf = toolsBy((chat) => {
    const at = places(chat)
    return withLeave(appPrograms(minding(chat), chat, at), chat, () => at.ended?.())
  })
  const line = appsDone({
    tool: ({ chat, folder, seen }) => ({
      ends: talk.calls(chat, folder, seen),
      tool: toolOf(chat),
    }),
    asks: handsAsksNow,
    word: answerHandsAsk,
    shown: () => chatsShown(machine.store.snapshot().view, talk.state()),
  })
  const follows = [
    followHandsAsks(() => {
      line.tell()
      line.shows()
    }),
    machine.store.subscribe(line.shows),
    talk.subscribe(line.shows),
  ]
  const words = pageChannel(DRAFTS)
  const alone = followDraftWay(machine.store.host, words, { from: 'wing', chat: talk.chatNow })
  const unmount = mountSpot(root, { store: machine.store, talk, port: shell })
  return () => {
    for (const unfollow of follows) unfollow()
    alone()
    words.close()
    line.stop()
    unmount()
    talk.stop()
    machine.dispose()
    void machine.host.close()
  }
}
