/**
 * Everything under the conversation: suggested prompts between turns, a warning when the harness
 * nears a plan limit and the workspace's Git chips over the composer, and the composer itself. In the composer's top
 * stand the strips about what is going on (the plan, prompts queued behind the running turn, the
 * subagents, the work in the background); a question waiting on the person takes the field's
 * place, and so does the opened subagent's panel, as a subagent takes no messages. The composer is keyed by session, so its draft is the session's own.
 */
import type {
  HarnessView,
  PlanUsage,
  SessionView,
  SettingsView,
  WorkspaceView,
} from '@localix-code/contracts'

import type { FolderSlot } from '../composer/folder-button.tsx'
import type { DraftSlot } from '../composer/toolbar.tsx'
import { Composer } from '../composer/composer.tsx'
import { BUSY } from '../lib/session-facts.ts'
import { AgentsStrip } from './agents-strip.tsx'
import { Asks, asking } from './asks.tsx'
import { BackgroundStrip } from './background-strip.tsx'
import { Plan } from './plan.tsx'
import { PlanWarning } from './plan-warning.tsx'
import { PromptSuggestions } from './prompt-suggestions.tsx'
import { Queue } from './queue.tsx'
import { SubagentPanel } from './subagent-panel.tsx'
import { useSubagents } from '../session/subagents/subagents-context.tsx'
import { GitChips } from './git-chips.tsx'

export interface DockProps {
  readonly session: SessionView
  readonly settings: SettingsView
  readonly harnesses: readonly HarnessView[]
  readonly limits: readonly PlanUsage[]
  /** The workspace: its Git for the chips over the composer. */
  readonly workspace: WorkspaceView
  /** A new chat: its options may still be loading. */
  readonly draft?: DraftSlot | undefined
  readonly folder?: FolderSlot | undefined
}

/** The strips in the composer's top; empty ones draw nothing. */
function Strips({ session }: { readonly session: SessionView }) {
  const busy = BUSY[session.turn.state]
  return (
    <div className="lx-composer-head">
      <Plan entries={session.plan} busy={busy} />
      <Queue session={session} />
      <AgentsStrip />
      <BackgroundStrip session={session} />
    </div>
  )
}

/** What takes the field's place: a question first, else the opened subagent; null for none. */
function useInstead(session: SessionView) {
  const subagents = useSubagents()
  const opened = subagents.shown ? subagents.byId.get(subagents.shown) : undefined
  if (asking(session)) return <Asks session={session} />
  return opened ? <SubagentPanel key={opened.id} subagent={opened} /> : null
}

export function Dock(props: DockProps) {
  const { session, settings, harnesses, limits, workspace, draft, folder } = props
  const busy = BUSY[session.turn.state]
  const instead = useInstead(session)
  const suggest = !busy && !asking(session) && session.suggestions.length > 0
  return (
    <div className="lx-dock">
      {suggest ? (
        <PromptSuggestions session={session.id} suggestions={session.suggestions} />
      ) : null}
      <PlanWarning limits={limits} />
      <GitChips workspace={workspace} />
      <Composer
        key={session.id}
        session={session}
        settings={settings}
        harnesses={harnesses}
        draft={draft}
        folder={folder}
        head={<Strips session={session} />}
        instead={instead}
      />
    </div>
  )
}
