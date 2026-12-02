/**
 * The commands a new chat offers before it exists. The daemon says them in `session/options`
 * (the draft's); a daemon that did not falls back to the commands of a chat already open with
 * the same agent, in the same folder first: they are what the new one will have.
 */
import type { CommandView, HarnessId, ViewState } from '@localix-code/contracts'

const NONE: readonly CommandView[] = []

export function draftCommands(
  state: Pick<ViewState, 'draft' | 'open'>,
  harness: HarnessId | null,
  cwd: string,
): readonly CommandView[] {
  if (state.draft.commands.length > 0) return state.draft.commands
  if (harness === null) return NONE
  const same = Object.values(state.open).filter(
    (session) => session.harness?.id === harness && session.commands.length > 0,
  )
  const here = same.find((session) => session.cwd === cwd)
  return (here ?? same[0])?.commands ?? NONE
}
