/**
 * Small facts about a session the ui draws by: whether its turn keeps the composer busy, why a
 * turn ended in words, its title, how full its context is, the plan usage of its harness, and which of its
 * options are the model and the mode.
 */
import type {
  PlanUsage,
  OptionView,
  SessionRow,
  TurnState,
  UsageView,
  ViewState,
} from '@localix-code/contracts'

/** A turn that is not idle keeps the stop button and the working line. */
export const BUSY: { readonly [S in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

/** A turn the agent is working in (not waiting on the person). */
export const RUNNING: { readonly [S in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: false,
}

/** Why a turn ended, when it is worth a line; `end_turn` (a plain finish) is not. */
const STOP_WORDS: Readonly<Record<string, string | null>> = {
  end_turn: null,
  cancelled: 'Stopped',
  max_tokens: 'Stopped at the output limit',
  max_turn_requests: 'Stopped at the turn limit',
  refusal: 'The agent declined to go on',
  // A failed turn is told by the core's notice, with the agent's reason.
  error: null,
}

export function stopWords(reason: string | null): string | null {
  if (reason === null) return null
  return reason in STOP_WORDS
    ? (STOP_WORDS[reason] ?? null)
    : `Ended: ${reason.replaceAll('_', ' ')}`
}

/** The share of the context in use, 0 to 100; null when either side is unknown. */
export function contextShare(usage: UsageView | null): number | null {
  if (!usage || usage.contextUsed === null || !usage.contextSize) return null
  return Math.min(100, Math.max(0, (usage.contextUsed / usage.contextSize) * 100))
}

export interface PlacedOptions {
  readonly model: OptionView | null
  readonly mode: OptionView | null
  /** Everything else (reasoning effort, toggles), in the agent's order. */
  readonly rest: readonly OptionView[]
}

/** The session's options by where the composer puts them. */
export function placeOptions(options: readonly OptionView[]): PlacedOptions {
  const model = options.find((option) => option.category === 'model') ?? null
  const mode = options.find((option) => option.category === 'mode') ?? null
  return {
    model,
    mode,
    rest: options.filter((option) => option !== model && option !== mode),
  }
}

/** The plan usage of the harness a session runs in (none or one). */
export function limitsFor(state: ViewState, harness: string | null): readonly PlanUsage[] {
  return harness === null ? [] : state.limits.filter((limit) => limit.harness === harness)
}

/** A session's title as every list and head says it. */
export function sessionTitle(row: Pick<SessionRow, 'title'>): string {
  return row.title.trim() || 'Untitled session'
}

/** Whether the device's decisions deny an action (`sessions.delete`…). */
export function denies(state: ViewState, action: string): boolean {
  return state.connection.denied.includes(action)
}
