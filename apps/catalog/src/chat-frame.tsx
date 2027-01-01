/**
 * An open chat in the whole window (`?window=chat&story=<name>`): the ui's own `Workspace` with a
 * project open and the story's chat in its pane, its computer ready, so what the chat opens over
 * itself (the model picker, a menu, the usage card) is seen and measured in the window a person
 * has, its side and title bar around it. The tests open it by its address; it is not in the
 * catalogue's list, since on a phone a chat scrolls under the title line, where the list's geometry
 * rule would read its words as crowding the line's glyphs. With `&devices=<state>` the computer has
 * the devices of that frame (`device-frame.tsx`), their view chosen in the side; with
 * `&beside=<before|after>` the shop's file and its checkout on an iPhone stand beside the chat
 * (`shop-desk.ts`), and with `&hears` the computer hears what is said, so the field has its call and
 * its microphone; with `&mac=<on|off>` it has Wing, and the chat may use the Mac's apps or may not, and
 * `&update=<ready|failed>` has an update of the app there.
 */
import { CWD, SHOP_CHANGES, story, VOICES } from '@localix-code/fixtures'
import { createWorkspaceAsks, DevicesContext, letMac } from '@localix-code/ui'
import { useState } from 'react'

import { devicesOf } from './device-frame.tsx'
import type { Beside } from './shop-desk.ts'
import { DESK_CHAT, DESK_DOCS, DESK_READERS, deskDevices } from './shop-desk.ts'
import { ProjectWindow } from './away-frame.tsx'
import { updatingApp } from './updating-app.ts'
import { wingIsThere } from './wing-there.ts'
import { computersSlot, partsOf } from './window-parts.tsx'

/** `changes` opens what the shop's task changed, as Open diff and Review all do. */
export function ChatWindow(props: {
  readonly story: string
  readonly changes: boolean
  readonly devices: string | null
  readonly beside: Beside | null
  readonly hears: boolean
  /** `on` or `off`: the computer has Wing, and the chat may use its apps or may not. */
  readonly mac: string | null
  /** The app's own update, as it stands: `ready`, `failed`. */
  readonly update: string | null
}) {
  const [{ parts, folder, asks, devices }] = useState(() => {
    const { state, route } = story(props.story, Date.now())
    // The story's own project, so its side lists that project's chats.
    const at = Object.values(state.open)[0]?.cwd ?? CWD
    const name = at.split('/').at(-1) ?? 'project'
    const made = partsOf({
      ...state,
      ...(props.hears ? { voice: VOICES.ready } : {}),
      workspace: { ...state.workspace, folders: [{ path: at, name }] },
    })
    made.store.receive({ type: 'route', route })
    const asked = createWorkspaceAsks()
    if (props.changes)
      asked.ask({
        kind: 'compare',
        files: SHOP_CHANGES,
        title: `${SHOP_CHANGES.length} files changed`,
      })
    const chat = 'session' in route ? route.session : null
    if (props.mac !== null) {
      wingIsThere()
      letMac(chat ?? 'draft', props.mac === 'on')
    }
    if (props.beside !== null && chat !== null) {
      made.docs.change(chat, () => DESK_DOCS)
      made.layout.change({ chat: DESK_CHAT })
    }
    if (props.devices !== null) made.layout.change({ view: 'devices' })
    const devicesHere =
      props.beside !== null
        ? deskDevices(props.beside)
        : props.devices === null
          ? null
          : devicesOf(props.devices)
    return { parts: made, folder: at, asks: asked, devices: devicesHere }
  })
  return (
    <DevicesContext.Provider value={devices}>
      <ProjectWindow
        parts={parts}
        machines={computersSlot({ kind: 'ready' })}
        folder={folder}
        asks={asks}
        {...(props.beside === null ? {} : { readers: DESK_READERS })}
        {...(props.update === null ? {} : { app: updatingApp(props.update) })}
        computer={folder === CWD ? 'Studio' : 'MacBook Pro'}
      />
    </DevicesContext.Provider>
  )
}
