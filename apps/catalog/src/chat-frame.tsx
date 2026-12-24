/**
 * An open chat in the whole window (`?window=chat&story=<name>`): the ui's own `Workspace` with a
 * project open and the story's chat in its pane, its computer ready, so what the chat opens over
 * itself (the model picker, a menu, the usage card) is seen and measured in the window a person
 * has, its side and title bar around it. The tests open it by its address; it is not in the
 * catalogue's list, since on a phone a chat scrolls under the title line, where the list's geometry
 * rule would read its words as crowding the line's glyphs.
 */
import { CWD, SHOP_CHANGES, story } from '@localix-code/fixtures'
import { createWorkspaceAsks } from '@localix-code/ui'
import { useState } from 'react'

import { ProjectWindow } from './away-frame.tsx'
import { computersSlot, partsOf } from './window-parts.tsx'

/** `changes` opens what the shop's task changed, as Open diff and Review all do. */
export function ChatWindow(props: { readonly story: string; readonly changes: boolean }) {
  const [{ parts, folder, asks }] = useState(() => {
    const { state, route } = story(props.story, Date.now())
    // The story's own project, so its side lists that project's chats.
    const at = Object.values(state.open)[0]?.cwd ?? CWD
    const name = at.split('/').at(-1) ?? 'project'
    const made = partsOf({
      ...state,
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
    return { parts: made, folder: at, asks: asked }
  })
  return (
    <ProjectWindow
      parts={parts}
      machines={computersSlot({ kind: 'ready' })}
      folder={folder}
      asks={asks}
      computer={folder === CWD ? 'Studio' : 'MacBook Pro'}
    />
  )
}
