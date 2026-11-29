/**
 * Everything under the conversation, in reading order: the plan, the prompts queued behind the
 * running turn, the question waiting on the person, suggested prompts between turns, the
 * subagents at work and the work left running in the background, a warning when the harness
 * nears a plan limit, and the composer at the foot. The composer is keyed by
 * session, so its draft is the session's own.
 */
import type { HarnessView, PlanUsage, SessionView, SettingsView } from '@localix-acp/contracts'

import type { FolderSlot } from '../composer/folder-button.tsx'
import type { DraftSlot } from '../composer/toolbar.tsx'
import { Composer } from '../composer/composer.tsx'
import { BUSY } from '../lib/session-facts.ts'
import { Asks } from './asks.tsx'
import { BackgroundStrip } from './background-strip.tsx'
import { Plan } from './plan.tsx'
import { PlanWarning } from './plan-warning.tsx'
import { PromptSuggestions } from './prompt-suggestions.tsx'
import { Queue } from './queue.tsx'
import { SubagentStrip } from './subagent-strip.tsx'

export interface DockProps {
  readonly session: SessionView
  readonly settings: SettingsView
  readonly harnesses: readonly HarnessView[]
  readonly limits: readonly PlanUsage[]
  /** A new chat: its options may still be loading. */
  readonly draft?: DraftSlot | undefined
  readonly folder?: FolderSlot | undefined
}

export function Dock({ session, settings, harnesses, limits, draft, folder }: DockProps) {
  const busy = BUSY[session.turn.state]
  const suggest = !busy && session.asks.length === 0 && session.suggestions.length > 0
  return (
    <div className="lx-dock">
      <Plan entries={session.plan} busy={busy} />
      {session.queue.length > 0 ? <Queue session={session.id} queue={session.queue} /> : null}
      <Asks session={session} />
      {suggest ? (
        <PromptSuggestions session={session.id} suggestions={session.suggestions} />
      ) : null}
      <SubagentStrip />
      <BackgroundStrip session={session} />
      <PlanWarning limits={limits} />
      <Composer
        key={session.id}
        session={session}
        settings={settings}
        harnesses={harnesses}
        limits={limits}
        draft={draft}
        folder={folder}
      />
    </div>
  )
}
