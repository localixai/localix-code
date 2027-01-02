/**
 * The session route: the conversation and the dock, nothing over them (the view's title bar, or
 * the editor tab's, carries the title and the chat's actions). A session that is listed but not
 * open yet is asked for once and drawn as quiet bottom-aligned placeholders inside the transcript
 * slot while the dock stays mounted at the bottom from frame 0.
 */
import type {
  ItemId,
  OptionView,
  PlanUsage,
  SessionId,
  SessionRow,
  SessionView,
  ViewState,
} from '@localix-code/contracts'
import { useEffect, useMemo, useRef } from 'react'

import { useArrives } from '../controls/skeleton.tsx'
import { useComposerSlot } from '../composer/composer-handle.tsx'
import { DropZone } from '../composer/drop-zone.tsx'
import { HostProvider, useHost } from '../host.tsx'
import { useKeyboardSwipe } from '../lib/keyboard-swipe.ts'
import { Dock } from '../dock/dock.tsx'
import { useDropAlert } from '../dock/drop-alert.ts'
import { OpeningLog } from './opening-log.tsx'
import type { SessionScope } from './session-context.tsx'
import { SessionScopeProvider } from './session-context.tsx'
import { SubagentsProvider } from './subagents/subagents-context.tsx'
import { Transcript } from './transcript.tsx'
import { EmptyDraft } from '../home/empty-draft.tsx'
import { MachineWait } from '../home/machine-wait.tsx'
import { useWatchedDraft } from '../home/watched-draft.ts'

const EMPTY_ASKED: ReadonlySet<ItemId> = new Set()
const EMPTY_LIMITS: readonly PlanUsage[] = []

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

/** Fallback options while a cold session opens, only when they match the session's harness. */
function coldOptions(state: ViewState, row: SessionRow | undefined): readonly OptionView[] {
  if (!row?.harness || state.draft.harness === row.harness.id) return state.draft.options
  return []
}

/** Provisional session view kept while a cold session opens so `<Dock>` stays mounted at frame 0. */
function provisionalSession(
  id: SessionId,
  row: SessionRow | undefined,
  options: readonly OptionView[],
): SessionView {
  return {
    id,
    title: row?.title ?? '',
    cwd: row?.cwd ?? '',
    harness: row?.harness ?? null,
    open: 'opening',
    turn: { state: row?.turn ?? 'idle', since: null, stopReason: null },
    items: [],
    asks: [],
    options,
    commands: [],
    plan: [],
    usage: null,
    history: 'loading',
    queue: [],
    queueHeld: null,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

/** Whether the session still waits for its first tail commit, and what title the skeleton shows. */
function openingTitle(
  row: SessionRow | undefined,
  session: SessionView | undefined,
): string | null {
  if (session && (session.open === 'live' || session.items.length > 0)) return null
  return session?.title || row?.title || 'Opening chat'
}

/** The plan limits of the chat's agent. */
function useLimits(all: readonly PlanUsage[], harness: PlanUsage['harness'] | null) {
  return useMemo(
    () => (harness === null ? EMPTY_LIMITS : all.filter((limit) => limit.harness === harness)),
    [all, harness],
  )
}

export interface SessionScreenProps {
  readonly state: ViewState
  readonly id: SessionId
  /** The dock alone: nothing of the talk is to be read (the window over another app, before there is any). */
  readonly bare?: boolean
}

function SessionBody({ state, id, bare = false }: SessionScreenProps) {
  const host = useHost()
  const slot = useComposerSlot()
  const draft = useWatchedDraft(host, id)
  const row = state.sessions.find((entry) => entry.id === id)
  const live = state.open[id]
  useOpenOnce(id, live !== undefined, row !== undefined)
  const waiting = openingTitle(row, live)
  const arrives = useArrives(waiting !== null)
  const fallback = coldOptions(state, row)
  const session = useMemo<SessionView>(() => {
    if (!live) return provisionalSession(id, row, fallback)
    if (waiting !== null && live.options.length === 0 && fallback.length > 0) {
      return { ...live, options: fallback }
    }
    return live
  }, [live, id, row, waiting, fallback])
  const asked = useMemo(() => {
    const ids = new Set<ItemId>()
    for (const ask of session.asks) if ('tool' in ask && ask.tool) ids.add(ask.tool)
    return ids.size === 0 ? EMPTY_ASKED : ids
  }, [session.asks])
  const cwd = session.cwd || null
  const showThoughts = state.settings.showThoughts
  // Built from the session's stable parts only, so a streaming reply does not redraw every row.
  const scope = useMemo<SessionScope>(
    () => ({ id, cwd, asked, showThoughts, post: host.post }),
    [id, cwd, asked, showThoughts, host],
  )
  const harness = session.harness
  const harnessId = harness?.id ?? null
  const dropped = useDropAlert(state)
  const icon = state.connection.harnesses.find((h) => h.id === harnessId)?.icon ?? null
  const limits = useLimits(state.limits, harnessId)
  const transcript = () =>
    waiting !== null ? (
      <div className="lx-transcript lx-session-opening" aria-busy="true" aria-label={waiting}>
        <MachineWait>
          <OpeningLog />
        </MachineWait>
      </div>
    ) : (
      <Transcript
        session={session}
        icon={icon}
        className={arrives}
        empty={<EmptyDraft workspace={state.workspace} slot={slot} quiet={!draft.empty} agent />}
      />
    )
  return (
    <SessionScopeProvider value={scope}>
      <DropZone slot={slot} className="lx-session">
        <SubagentsProvider session={id} all={session.subagents} items={session.items}>
          {bare ? null : transcript()}
          <HostProvider value={draft.host}>
            <Dock
              workspace={state.workspace}
              session={session}
              settings={state.settings}
              harnesses={state.connection.harnesses}
              signedIn={state.agents.signedIn}
              busy={state.agents.busy}
              limits={limits}
              alert={dropped}
            />
          </HostProvider>
        </SubagentsProvider>
      </DropZone>
    </SessionScopeProvider>
  )
}

export function SessionScreen(props: SessionScreenProps) {
  // A swipe down over the chat puts the on-screen keyboard away.
  useKeyboardSwipe()
  return <SessionBody key={props.id} {...props} />
}
