/**
 * Everything under the conversation: suggested prompts between turns, the one line over the
 * composer that says what came of the person's own act (a file not attached, `said-alert.ts`), or
 * what needs them (a sign-in the agent wants, the chat's live failure, a plan limit near, an update of the app that waits:
 * `alerts.ts`), or else a tip (`tip-alert.ts`), and the workspace's Git chips, and the composer itself. In the composer's top
 * stand the strips about what is going on (the plan, prompts queued behind the running turn, the
 * subagents and commands at work); a question waiting on the person takes the field's place. While a
 * subagent's own work is on the screen its foot stands alone here: the strips, the chips and the
 * suggestions are the chat's. The composer is keyed by session, so its draft is the session's own.
 */
import type {
  AgentsView,
  HarnessId,
  HarnessView,
  PlanUsage,
  SessionView,
  SettingsView,
  SignInState,
  WorkspaceView,
} from '@localix-code/contracts'
import { memo } from 'react'

import type { FolderSlot } from '../composer/folder-button.tsx'
import type { DraftSlot } from '../composer/toolbar.tsx'
import { Composer } from '../composer/composer.tsx'
import { BUSY, RUNNING } from '../lib/session-facts.ts'
import { mainItems } from '../lib/subagents.ts'
import { useSlots } from '../slots.tsx'
import { Asks, asking } from './asks.tsx'
import type { Alert } from './alert.ts'
import { AlertLine } from './alert-line.tsx'
import { useAlert } from './alerts.ts'
import { useSaidAlert } from './said-alert.ts'
import { useTipAlert } from './tip-alert.ts'
import { Plan } from './plan.tsx'
import { PromptSuggestions } from './prompt-suggestions.tsx'
import { Queue } from './queue.tsx'
import { SubagentFoot } from './subagent-foot.tsx'
import { WorkStrip } from './work-strip.tsx'
import { useSubagents } from '../session/subagents/subagents-context.tsx'
import { GitChips } from './git-chips.tsx'
import { opensAloud } from '../voice/aloud.ts'

export interface DockProps {
  readonly session: SessionView
  readonly settings: SettingsView
  readonly harnesses: readonly HarnessView[]
  readonly limits: readonly PlanUsage[]
  /** Each agent's sign-in as it last said it, for the offer over the composer. */
  readonly signedIn: Readonly<Record<HarnessId, SignInState>>
  /** What is being done to each agent: a sign-in under way is said over the composer. */
  readonly busy?: AgentsView['busy']
  /** The page's own word over the composer (a chat that did not start). */
  readonly alert?: Alert | null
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
      <WorkStrip session={session} />
    </div>
  )
}

/** What takes the field's place outside of asks: an opened subagent's foot, else null. */
function useSubagentInstead() {
  const subagents = useSubagents()
  const opened = subagents.shown ? subagents.byId.get(subagents.shown) : undefined
  return opened ? <SubagentFoot key={opened.id} subagent={opened} /> : null
}

/** What stands over the composer: suggested prompts, the one line of news, the workspace's chips. */
function Over(props: {
  readonly session: SessionView
  readonly suggest: boolean
  readonly said: Alert | null
  readonly workspace: WorkspaceView
}) {
  const { session, suggest, said, workspace } = props
  const { small } = useSlots()
  return (
    <>
      {suggest ? (
        <PromptSuggestions session={session.id} suggestions={session.suggestions} />
      ) : null}
      {said ? <AlertLine alert={said} /> : null}
      {small ? null : <GitChips workspace={workspace} />}
    </>
  )
}

const DOCK_SESSION_KEYS = [
  'id',
  'open',
  'asks',
  'options',
  'commands',
  'plan',
  'queue',
  'queueHeld',
  'suggestions',
  'usage',
  'harness',
  'background',
] as const

/** Compares only the session slices Dock renders so 60fps streaming never redraws the composer; on a call it is drawn once, as
 *  the opening of the answer can be said. */
function sameSessionForDock(a: SessionView, b: SessionView): boolean {
  if (a === b) return true
  if (a.turn.state !== b.turn.state || a.items.length > 0 !== b.items.length > 0) return false
  for (const key of DOCK_SESSION_KEYS) if (a[key] !== b[key]) return false
  if (opensAloud(a.id, a.items) !== opensAloud(b.id, b.items)) return false
  const idle = !RUNNING[b.turn.state] && b.asks.length === 0
  return !idle || a.items === b.items
}

const DOCK_PROP_KEYS = [
  'settings',
  'harnesses',
  'limits',
  'signedIn',
  'busy',
  'alert',
  'workspace',
  'draft',
  'folder',
] as const

/** Custom comparator for `Dock`: skips re-rendering while an active turn streams transcript items. */
export function sameDock(prev: DockProps, next: DockProps): boolean {
  for (const key of DOCK_PROP_KEYS) if (prev[key] !== next[key]) return false
  return sameSessionForDock(prev.session, next.session)
}

export const Dock = memo(function Dock(props: DockProps) {
  const { session, settings, harnesses, limits, workspace, draft, folder, signedIn } = props
  const busy = BUSY[session.turn.state]
  const instead = useSubagentInstead()
  const ask = asking(session) ? <Asks session={session} /> : null
  const suggest = !busy && !asking(session) && session.suggestions.length > 0
  const idle = !RUNNING[session.turn.state] && session.asks.length === 0
  // What the host said of the person's own act (a file not attached) comes first: it is what
  // they just did; hidden, what else there is shows again.
  const hostSaid = useSaidAlert(session.id)
  const listed = useAlert({
    harness: session.harness,
    harnesses,
    signedIn,
    ...(props.busy ? { busy: props.busy } : {}),
    // Live failures only surface while idle, so skip scanning `session.items` during streaming.
    chat: draft || !idle ? null : { id: session.id, items: mainItems(session.items) },
    idle,
    limits,
    page: props.alert ?? null,
  })
  const alert = hostSaid ?? listed
  // A tip is said only when nothing else is over the composer, the suggested prompts included.
  const tip = useTipAlert(session, settings.enterSends)
  const said = alert ?? (suggest ? null : tip)
  // A question of the chat's comes over a subagent's work too, with all that stands around it.
  const inside = instead !== null && ask === null
  return (
    <div className="lx-dock">
      {inside ? null : (
        <Over session={session} suggest={suggest} said={said} workspace={workspace} />
      )}
      <Composer
        key={session.id}
        session={session}
        settings={settings}
        harnesses={harnesses}
        draft={draft}
        folder={folder}
        head={inside ? null : <Strips session={session} />}
        ask={ask}
        askCount={session.asks.length}
        instead={instead}
      />
    </div>
  )
}, sameDock)
