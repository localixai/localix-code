/**
 * The home route is a new chat, as an empty session (the view's title bar carries New Chat and
 * History; nothing stands over it here): a quiet empty state, and the composer, focused, whose toolbar is a session's: the new chat's mode, model (the
 * model decides the harness) with its settings in the model's picker (`ViewState.draft`, set by
 * `draft.option`), and the folder when the workspace has several. There is no session until the
 * first prompt: sending it asks the host for one with that prompt (`use-first-prompt.ts`); the
 * chat's middle says it is starting, or why it failed with a Retry (`launch-state.tsx`). While the daemon starts, placeholders.
 */
import type {
  CommandView,
  HarnessView,
  Intent,
  OptionView,
  SessionId,
  SessionView,
  ViewState,
} from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { useEffect, useMemo, useState } from 'react'

import type { Slot } from '../composer/composer-handle.tsx'
import { useComposerSlot } from '../composer/composer-handle.tsx'
import { useSlots } from '../slots.tsx'
import { DropZone } from '../composer/drop-zone.tsx'
import { Dock } from '../dock/dock.tsx'
import type { UiHost } from '../host.tsx'
import { HostProvider, useHost } from '../host.tsx'
import { draftCommands } from '../lib/draft-commands.ts'
import { denies, limitsFor } from '../lib/session-facts.ts'
import { StartListWaiting } from '../controls/start-list.tsx'
import { folderName } from '../lib/paths.ts'
import { useKeyboardSwipe } from '../lib/keyboard-swipe.ts'
import { useDraftFolder } from './use-draft-folder.ts'
import { EmptyDraft } from './empty-draft.tsx'
import type { AgentStand } from '../first-run/agent-step.tsx'
import { useAgentStep } from '../first-run/agent-step.tsx'
import { LaunchState } from './launch-state.tsx'
import { NoFolder } from './no-folder.tsx'
import { useShowAgents } from './history.tsx'
import { canStartChat } from './start-rows.ts'
import { SetupProgress, useSetupStep } from './setup-progress.tsx'
import type { FirstPrompt } from './use-first-prompt.ts'
import { useFirstPrompt } from './use-first-prompt.ts'
import { useWatchedDraft } from './watched-draft.ts'
import type { Alert } from '../dock/alert.ts'
import { NEW_CHAT_DRAFT } from '../workspace/new-work.ts'
import { ComposerWaiting } from '../workspace/window-skeleton.tsx'
import { MachineWait } from './machine-wait.tsx'

/** The draft's own id: it keeps the unsent text across a reload, and is never sent. */
const DRAFT = sessionId(NEW_CHAT_DRAFT) as SessionId

/** The draft as a session the dock can draw; `opening` while its first prompt waits, so it cannot send. */
function draftView(
  harness: HarnessView | null,
  offer: { readonly options: readonly OptionView[]; readonly commands: readonly CommandView[] },
  cwd: string,
  waiting: boolean,
): SessionView {
  return {
    id: DRAFT,
    title: '',
    cwd,
    harness: harness ? { id: harness.id, name: harness.name } : null,
    open: waiting ? 'opening' : 'live',
    turn: { state: 'idle', since: null, stopReason: null },
    items: [],
    asks: [],
    options: offer.options,
    commands: offer.commands,
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: null,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

/** The host as the draft's composer sees it: its prompt starts the chat, nothing else of it is sent. */
function useDraftHost(start: FirstPrompt['send']): { host: UiHost; empty: boolean } {
  const { host, empty } = useWatchedDraft(useHost(), DRAFT)
  const draftHost = useMemo(() => {
    const post = (intent: Intent) => {
      if (!('session' in intent) || intent.session !== DRAFT) return host.post(intent)
      // One of the new chat's options: the host sets the draft's.
      if ('option' in intent && 'value' in intent) {
        return host.post({ type: 'draft.option', option: intent.option, value: intent.value })
      }
      if ('parts' in intent && 'key' in intent) start(intent.key, intent.parts)
      return undefined
    }
    return { ...host, post }
  }, [host, start])
  return { host: draftHost, empty }
}

function Starting() {
  const step = useSetupStep()
  const { noDaemon } = useSlots()
  if (noDaemon !== undefined)
    return <div className="lx-draft-body lx-draft-waiting">{noDaemon}</div>
  if (step !== null) {
    return (
      <div className="lx-draft-body">
        <SetupProgress step={step} />
      </div>
    )
  }
  // The new chat stands as it will, its mark over its rows' places, while localixd starts.
  return (
    <div className="lx-draft-body" aria-busy="true" aria-label="Starting localixd">
      <MachineWait>
        <div className="lx-empty-draft">
          <span className="lx-empty-mark" aria-hidden="true" />
          <StartListWaiting count={4} />
        </div>
      </MachineWait>
    </div>
  )
}

interface BodyProps {
  readonly state: ViewState
  readonly allowed: boolean
  readonly slot: Slot
  readonly quiet: boolean
  readonly first: FirstPrompt
  /** The step that chooses the computer's first agent, where it has none. */
  readonly agent: AgentStand
}

/** A chat that did not start, said over the composer with its Retry; null when none failed. Where
 *  no agent runs, the daemon's refusal says nothing to a person: the line says what is missing,
 *  with the way to add one. */
function launchAlert(
  first: FirstPrompt,
  runs: boolean,
  showAgents: (() => void) | null,
): Alert | null {
  if (first.error === null) return null
  if (!runs)
    return {
      tone: 'error',
      icon: 'warn',
      text: 'No coding agent runs on this computer yet.',
      aside: null,
      action: showAgents ? { label: 'Add Agent…', run: showAgents } : null,
      hide: null,
    }
  return {
    tone: 'error',
    icon: 'warn',
    text: first.error,
    aside: null,
    action: { label: 'Retry', run: first.retry },
    hide: null,
  }
}

function Body(props: BodyProps) {
  if (props.state.connection.phase === 'starting' || props.agent.at === 'wait') return <Starting />
  if (props.agent.at === 'step')
    return <div className="lx-draft-body lx-draft-waiting">{props.agent.step}</div>
  if (props.allowed && props.state.workspace.folders.length === 0) {
    return (
      <div className="lx-draft-body lx-draft-waiting">
        <NoFolder
          projects={props.state.projects}
          home={props.state.system?.home ?? null}
          machine={props.state.system?.name ?? null}
        />
      </div>
    )
  }
  if (props.first.waiting) return <LaunchState />
  return (
    <div className="lx-draft-body">
      {props.allowed ? (
        <EmptyDraft
          workspace={props.state.workspace}
          slot={props.slot}
          quiet={props.quiet}
          agent={canStartChat(props.state.connection.harnesses)}
        />
      ) : (
        <p className="lx-quiet">This device may not start sessions.</p>
      )}
    </div>
  )
}

/** The draft as a session, with the options and commands a new chat in `cwd` would start with. */
function useDraftView(
  state: ViewState,
  harness: HarnessView | null,
  cwd: string,
  waiting: boolean,
): SessionView {
  const options = state.draft.options
  const commands = draftCommands(state, harness?.id ?? null, cwd)
  return useMemo(
    () => draftView(harness, { options, commands }, cwd, waiting),
    [harness, options, commands, cwd, waiting],
  )
}

/** The composer's place while localixd starts, where a chat may be started: drawn as the
 *  window's first frame drew it, so the foot never stands empty before the composer comes. */
function WaitingFoot(props: { readonly starting: boolean; readonly allowed: boolean }) {
  if (!props.starting || !props.allowed) return null
  // While the middle says why the computer cannot answer, the composer's place stands empty.
  return (
    <MachineWait say="nothing">
      <ComposerWaiting />
    </MachineWait>
  )
}

export function DraftScreen({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const [folder, setFolder] = useState<string | null>(null)
  const harness = state.connection.harnesses.find((h) => h.id === state.draft.harness) ?? null
  const cwd = folder ?? state.workspace.folders[0]?.path ?? null
  useDraftFolder((intent) => host.post(intent), cwd)
  const allowed = !denies(state, 'sessions.start')
  const first = useFirstPrompt(DRAFT, { harness: null, cwd })
  const { host: draftHost, empty } = useDraftHost(first.send)
  // A swipe down over the chat puts the on-screen keyboard away.
  useKeyboardSwipe()
  const slot = useComposerSlot()
  const showAgents = useShowAgents()
  const view = useDraftView(state, harness, cwd ?? '', first.waiting !== null)
  const agent = useAgentStep(state)
  const starting = state.connection.phase === 'starting' || agent.at === 'wait'
  const chatting = !starting && agent.at === 'none'
  useEffect(() => {
    if (chatting) host.signal({ type: 'focus' })
  }, [host, chatting])
  const folders = state.workspace.folders
  const folderSlot =
    folders.length > 1 && cwd ? { name: folderName(cwd), choose: setFolder } : undefined
  return (
    <DropZone slot={slot} className="lx-session lx-draft">
      <Body
        state={state}
        allowed={allowed}
        slot={slot}
        quiet={!empty}
        first={first}
        agent={agent}
      />
      {cwd !== null && chatting && allowed ? (
        <HostProvider value={draftHost}>
          <Dock
            workspace={state.workspace}
            key={first.generation}
            session={view}
            settings={state.settings}
            harnesses={state.connection.harnesses}
            signedIn={state.agents.signedIn}
            busy={state.agents.busy}
            alert={launchAlert(first, canStartChat(state.connection.harnesses), showAgents)}
            limits={limitsFor(state, harness?.id ?? null)}
            draft={{ loading: state.draft.loading }}
            folder={folderSlot}
          />
        </HostProvider>
      ) : (
        <WaitingFoot starting={starting} allowed={allowed} />
      )}
    </DropZone>
  )
}
