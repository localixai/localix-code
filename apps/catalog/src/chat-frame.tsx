/**
 * An open chat in the whole window (`?window=chat&story=<name>`): the ui's own `Workspace` with a
 * project open and the story's chat in its pane, its computer ready, so what the chat opens over
 * itself (the model picker, a menu, the usage card) is seen and measured in the window a person
 * has, its side and title bar around it. The tests open it by its address; it is not in the
 * catalogue's list, since on a phone a chat scrolls under the title line, where the list's geometry
 * rule would read its words as crowding the line's glyphs.
 */
import { CWD, story } from '@localix-code/fixtures'
import { useState } from 'react'

import { ProjectWindow } from './away-frame.tsx'
import { computersSlot, partsOf } from './window-parts.tsx'

export function ChatWindow(props: { readonly story: string }) {
  const [parts] = useState(() => {
    const { state, route } = story(props.story, Date.now())
    const name = CWD.split('/').at(-1) ?? 'project'
    const made = partsOf({
      ...state,
      workspace: { ...state.workspace, folders: [{ path: CWD, name }] },
    })
    made.store.receive({ type: 'route', route })
    return made
  })
  return <ProjectWindow parts={parts} machines={computersSlot({ kind: 'ready' })} />
}
