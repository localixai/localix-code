/** The Git view's message field and its one push button under it, both the side's whole width
(the field grows with what is written): Commit in words, lit only when there is a message and
something to commit, on a phone as everywhere, as a phone's own Git apps put it. What is
committed needs no choice (the staged changes, else the tracked ones); amending is the branch
row's ⋯. */
import { useLayoutEffect, useRef } from 'react'
import { chordWords } from '../workspace/keys.ts'
import { commitButton, type State, type GitOp } from '@localix-code/view/git'

// The field grows a line at a time from one to eight, then scrolls (16 pt lines).
const LINE = 16,
  MOST = 8

/** The commit `message` asks now, `amend` or not; none while the button is off. */
export function commitOf(state: State, message: string, amend: boolean): GitOp | null {
  if (!amend && commitButton(state, message, null).off) return null
  const tracked = !amend && state.staged.length === 0
  return { op: 'commit', message: message.trim(), amend, tracked }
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
  useLayoutEffect(() => {
    const node = field.current
    if (!node) return
    const line = Math.ceil(Number.parseFloat(getComputedStyle(node).lineHeight)) || LINE
    node.style.height = `${line}px`
    node.style.height = `${Math.min(Math.max(node.scrollHeight, line), line * MOST)}px`
  }, [message])
  const button = commitButton(state, message, busy)
  // ⌘↩ (Ctrl+Enter off a Mac) commits; a touch screen is offered no chord.
  const commitWords = chordWords('cmd+enter')
  const push = (
    <button
      type="button"
      className={`btn git-commit${button.off ? '' : ' go'}`}
      disabled={button.off}
      title={button.why}
      aria-busy={busy === 'commit' || undefined}
      onClick={() => commit(false)}
    >
      <span>{button.label}</span>
    </button>
  )
  return (
    <div className="git-compose">
      <label className="field git-field">
        <textarea
          ref={field}
          rows={1}
          value={message}
          spellCheck
          aria-label="Commit message"
          placeholder={commitWords === '' ? 'Message' : `Message (${commitWords} to commit)`}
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
      {push}
    </div>
  )
}
