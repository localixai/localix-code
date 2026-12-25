/**
 * The terminal of an agent's sign-in program, for the rare sign-in that wants more than a page: the
 * window's own terminal (`terminals/terminal-view.tsx`, its keys, its links, its copy and paste) in
 * the ui's sheet, on every host alike. A sheet and not a tab: the program lives as long as the
 * sign-in, so it comes over the step it belongs to, leaves nothing to close behind it and goes by
 * itself as the program ends. It is seen on this device alone, as the daemon keeps it.
 */
import type { HarnessId, Intent, ShownTerminal, SignInTerminal } from '@localix-code/contracts'
import { useCallback, useMemo } from 'react'

import { Drawer } from '../controls/drawer.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { TerminalView } from '../terminals/terminal-view.tsx'

/** The program's terminal as the terminal's view takes one; null while it does not run. */
function shownOf({ state, screen }: SignInTerminal, title: string): ShownTerminal | null {
  if (state.at !== 'running') return null
  return {
    state: { at: 'running', id: state.terminal },
    screen,
    title,
    back: 0,
    history: 0,
    secret: false,
    mouse: false,
  }
}

/** What the view asks of its terminal that a sign-in's has, as the sign-in is asked it. The rest (a
 *  history to scroll, a find) it has not. */
const ASKED: {
  readonly [K in 'term.keys' | 'term.size']: (
    id: HarnessId,
    intent: Extract<Intent, { type: K }>,
  ) => Intent
} = {
  'term.keys': (id, { keys }) => ({ type: 'agent.signin.keys', id, keys }),
  'term.size': (id, { cols, rows }) => ({ type: 'agent.signin.size', id, cols, rows }),
}

function useSignInPost({ id }: SignInTerminal): (intent: Intent) => void {
  const host = useHost()
  return useCallback(
    (intent) => {
      if (!Object.hasOwn(ASKED, intent.type)) return
      const ask = ASKED[intent.type as keyof typeof ASKED] as (
        id: HarnessId,
        intent: Intent,
      ) => Intent
      host.post(ask(id, intent))
    },
    [host, id],
  )
}

export function SignInTerminalSheet(props: {
  readonly run: SignInTerminal
  readonly name: string
  readonly open: boolean
  readonly close: () => void
}) {
  const { run, name } = props
  const title = `${name} Sign-In`
  const shown = useMemo(() => shownOf(run, title), [run, title])
  const post = useSignInPost(run)
  return (
    <Drawer
      open={props.open && shown !== null}
      close={props.close}
      title={title}
      head={{ lead: <Icon name="terminal" /> }}
      className="lx-signin-sheet"
    >
      {/* A finger on the terminal scrolls and selects there; the sheet moves by its head. */}
      <div className="lx-signin-sheet-body" data-vaul-no-drag="">
        {shown === null ? null : (
          <TerminalView shown={shown} entry={null} post={post} frame="pane" />
        )}
      </div>
    </Drawer>
  )
}
