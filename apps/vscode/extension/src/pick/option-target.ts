/**
 * Whose options a native pick changes, pure: a session's (the choice goes to the core as an
 * `option` intent for it) or, with no session, the new chat's draft (`ViewState.draft`, the
 * choice as `draft.option`). The pick's placeholder names it: "Model for Fix login", "Model for
 * the new chat".
 */
import type { CoreIntent, OptionView, SessionId, ViewState } from '@localix-code/contracts'

export interface OptionTarget {
  readonly options: readonly OptionView[]
  /** What the placeholder says the options are for. */
  readonly subject: string
  readonly intent: (option: string, value: string | boolean) => CoreIntent
}

/** The target of a pick; null for a session that is not open here. */
export function optionTarget(state: ViewState, session: SessionId | null): OptionTarget | null {
  if (session === null) {
    return {
      options: state.draft.options,
      subject: 'the new chat',
      intent: (option, value) => ({ type: 'draft.option', option, value }),
    }
  }
  const open = state.open[session]
  if (open === undefined) return null
  return {
    options: open.options,
    subject: open.title.length > 0 ? open.title : 'this session',
    intent: (option, value) => ({ type: 'option', session, option, value }),
  }
}
