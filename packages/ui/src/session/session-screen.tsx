/**
 * The session route: the conversation and the dock, nothing over them (the view's title bar, or
 * the editor tab's, carries the title and the chat's actions). A session that is listed but not
 * open yet is asked for once and drawn as placeholders until it arrives; while its history
 * replays a quiet line says so.
 */
import type { ItemId, SessionId, SessionView, ViewState } from '@localix-code/contracts'
import { useEffect, useMemo, useRef } from 'react'

import { subagentsOf } from '../lib/subagents.ts'
import { useComposerSlot } from '../composer/composer-handle.tsx'
import { DropZone } from '../composer/drop-zone.tsx'
import { useHost } from '../host.tsx'
import { BUSY, limitsFor } from '../lib/session-facts.ts'
import { useKeyboardSwipe } from '../lib/keyboard-swipe.ts'
import { Dock } from '../dock/dock.tsx'
import { OpeningLog } from './opening-log.tsx'
import type { SessionScope } from './session-context.tsx'
import { SessionScopeProvider } from './session-context.tsx'
import { SubagentsProvider } from './subagents/subagents-context.tsx'
import { steadyItems } from './steady-items.ts'
import { Transcript } from './transcript.tsx'
import { MachineWait } from '../home/machine-wait.tsx'

/** Placeholders where the chat will stand. No head: the open chat has none (the host's title bar
 *  names it), so the screen does not lose a line as the chat arrives. */
function Opening({ title }: { readonly title: string }) {
  return (
    <section className="lx-session lx-session-opening" aria-busy="true" aria-label={title}>
      <MachineWait>
        <OpeningLog />
      </MachineWait>
    </section>
  )
}

const EMPTY_ASKED: ReadonlySet<ItemId> = new Set()

/** Asks the host to open the session once, and retries once when `session/list` first lists it. */
function useOpenOnce(id: SessionId, open: boolean, listed: boolean) {
  const host = useHost()
  const asked = useRef<{ readonly id: SessionId; readonly listed: boolean } | null>(null)
  useEffect(() => {
    if (open) return
    if (asked.current?.id === id && (asked.current.listed || !listed)) return
    asked.current = { id, listed }
    host.post({ type: 'session.open', id })
  }, [host, id, open, listed])
}

/** The session with the rows last seen live while its history is fetched again (`steady-items.ts`). */
function useSteady(session: SessionView | undefined): SessionView | undefined {
  const held = useRef<{ readonly id: SessionId; readonly items: SessionView['items'] } | null>(null)
  if (!session) return session
  if (held.current?.id !== session.id) held.current = null
  if (session.open === 'live') held.current = { id: session.id, items: session.items }
  const items = steadyItems(session.open, session.items, held.current?.items ?? null)
  return items === session.items ? session : { ...session, items }
}

export function SessionScreen({
  state,
  id,
}: {
  readonly state: ViewState
  readonly id: SessionId
}) {
  const host = useHost()
  const slot = useComposerSlot()
  // A swipe down over the chat puts the on-screen keyboard away.
  useKeyboardSwipe()
  const session = useSteady(state.open[id])
  const listed = state.sessions.some((entry) => entry.id === id)
  useOpenOnce(id, session !== undefined, listed)
  const asked = useMemo(() => {
    const ids = new Set<ItemId>()
    for (const ask of session?.asks ?? []) if ('tool' in ask && ask.tool) ids.add(ask.tool)
    return ids.size === 0 ? EMPTY_ASKED : ids
  }, [session?.asks])
  const cwd = session ? session.cwd || null : null
  const busy = session ? BUSY[session.turn.state] : false
  const showThoughts = state.settings.showThoughts
  // Built from the session's stable parts only, so a streaming reply does not redraw every row.
  const agent = session?.harness?.id
  const scope = useMemo<SessionScope>(
    () => ({
      id,
      cwd,
      asked,
      busy,
      showThoughts,
      post: host.post,
      ...(agent ? { harness: agent } : {}),
    }),
    [id, cwd, asked, busy, showThoughts, host, agent],
  )
  if (!session) {
    const row = state.sessions.find((entry) => entry.id === id)
    return <Opening title={row?.title || 'Opening chat'} />
  }
  const harness = session.harness
  const icon = state.connection.harnesses.find((h) => h.id === harness?.id)?.icon ?? null
  return (
    <SessionScopeProvider value={scope}>
      <DropZone slot={slot} className="lx-session">
        <SubagentsProvider session={id} all={subagentsOf(session)} items={session.items}>
          <Transcript session={session} icon={icon} />
          <Dock
            workspace={state.workspace}
            session={session}
            settings={state.settings}
            harnesses={state.connection.harnesses}
            signedIn={state.agents.signedIn}
            busy={state.agents.busy}
            limits={limitsFor(state, harness?.id ?? null)}
          />
        </SubagentsProvider>
      </DropZone>
    </SessionScopeProvider>
  )
}
