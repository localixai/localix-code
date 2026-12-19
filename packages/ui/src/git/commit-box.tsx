/**
 * The Git view's commit bar: one light, translucent rounded surface holding the auto-growing
 * message field inline with a compact icon-only Commit button (`Commit` when files are staged,
 * else `Commit Tracked`, lit only when ready). When empty, the placeholder carries the quiet
 * change scope (`N staged`, `N tracked`, or `N untracked`), keeping the bar to one calm row at
 * rest and growing cleanly without an interior divider when narrow or multi-line.
 */
import { useLayoutEffect, useRef } from 'react'
import { Icon } from '../icons/icon.tsx'
import { chordWords } from '../workspace/keys.ts'
import { commitButton, trackedCount, type State, type GitOp } from '@localix-code/view/git'

// The field grows a line at a time from one to eight, then scrolls (16 pt lines).
const LINE = 16,
  MOST = 8

/** The commit `message` asks now, `amend` or not; none while the button is off. */
export function commitOf(state: State, message: string, amend: boolean): GitOp | null {
  if (!amend && commitButton(state, message, null).off) return null
  const tracked = !amend && state.staged.length === 0
  return { op: 'commit', message: message.trim(), amend, tracked }
}

/** Quiet change scope for the empty placeholder: staged count, else tracked, else untracked. */
function scopeText(state: State): string {
  if (state.staged.length > 0) return `${state.staged.length} staged`
  const tracked = trackedCount(state)
  if (tracked > 0) return `${tracked} tracked`
  return state.changes.length > 0 ? `${state.changes.length} untracked` : ''
}

/** Empty-field prompt: carries the quiet scope when present, else the desktop commit chord. */
function promptText(scope: string, chord: string): string {
  if (scope !== '') return `Message · ${scope}`
  return chord === '' ? 'Message' : `Message (${chord})`
}

export function CommitBox({
  state,
  message,
  write,
  commit,
  busy,
}: {
  state: State
  message: string
  write: (text: string) => void
  commit: (amend: boolean) => void
  busy: string | null
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const multiline = message.includes('\n')
  useLayoutEffect(() => {
    const node = field.current
    if (!node) return
    const line = Math.ceil(Number.parseFloat(getComputedStyle(node).lineHeight)) || LINE
    node.style.height = `${line}px`
    if (message !== '') {
      node.style.height = `${Math.min(Math.max(node.scrollHeight, line), line * MOST)}px`
    }
  }, [message])
  const button = commitButton(state, message, busy)
  const scope = scopeText(state)
  // ⌘↩ (Ctrl+Enter off a Mac) commits; a touch screen is offered no chord.
  const commitWords = chordWords('cmd+enter')
  const tip = button.why ?? (commitWords === '' ? undefined : `${button.label} (${commitWords})`)
  return (
    <div className="git-compose" data-multi={multiline ? '' : undefined}>
      <label className="field git-field">
        <textarea
          ref={field}
          rows={1}
          value={message}
          spellCheck
          aria-label="Commit message"
          placeholder={promptText(scope, commitWords)}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              !(event.metaKey || event.ctrlKey) ||
              event.altKey ||
              event.nativeEvent.isComposing
            )
              return
            event.preventDefault()
            commit(event.shiftKey)
          }}
          onInput={(event) => write(event.currentTarget.value)}
        />
      </label>
      <button
        type="button"
        className={`btn git-commit${button.off ? '' : ' go'}`}
        disabled={button.off}
        aria-label={button.label}
        title={tip ?? button.label}
        aria-busy={busy === 'commit' || undefined}
        onClick={() => commit(false)}
      >
        <Icon name="check" size={15} />
      </button>
    </div>
  )
}
