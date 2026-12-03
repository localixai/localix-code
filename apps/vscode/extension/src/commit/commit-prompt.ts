/**
 * What the agent is asked for a commit message, and what is kept of its reply, pure: the diff
 * (staged, or every uncommitted change when none is staged) cut at `MAX_DIFF` characters, the
 * repository's recent subjects so the message follows their style, the person's own rules over
 * that style when they set some, and the message alone from the reply.
 */

/** A diff is cut here: the start says what changed, and a commit message needs no more. */
export const MAX_DIFF = 60_000

export interface CommitAsk {
  readonly diff: string
  /** The latest commits' subjects, newest first. */
  readonly recent: readonly string[]
  /** Whether the diff is the staged changes, or every uncommitted change. */
  readonly staged: boolean
  /** The person's or the team's own rules (`localix.commitMessage.instructions`). */
  readonly rules?: string
}

export function commitPrompt(ask: CommitAsk): string {
  const what = ask.staged ? 'the staged changes' : 'the uncommitted changes (nothing is staged)'
  const cut = ask.diff.length > MAX_DIFF
  const diff = cut ? ask.diff.slice(0, MAX_DIFF) : ask.diff
  const style =
    ask.recent.length > 0
      ? `Follow the style of this repository's recent commit subjects:\n\n${ask.recent.join('\n')}\n\n`
      : ''
  const rules = ask.rules?.trim() ?? ''
  return [
    `Write a git commit message for ${what} below.`,
    rules === ''
      ? ''
      : `Follow these rules; where the recent subjects differ, these rules win:\n\n${rules}`,
    'A subject line of at most 72 characters, then, only if it helps, a blank line and a short body that says why.',
    `${style}Reply with the commit message only: no fence, no label, no comment, and run no tool.`,
    `\`\`\`diff\n${diff}\n\`\`\``,
    cut ? `The diff was cut at ${MAX_DIFF} characters.` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

const FENCE = /^```[\w-]*\n([\s\S]*?)\n?```$/
const LABEL = /^(?:commit message|message)\s*:\s*\n?/i

/** The message in the agent's reply: a fence or a label taken off, blank edges trimmed. */
export function messageOf(reply: string): string | null {
  let text = reply.trim()
  const fenced = FENCE.exec(text)
  if (fenced) text = (fenced[1] ?? '').trim()
  text = text.replace(LABEL, '').trim()
  return text === '' ? null : text
}
