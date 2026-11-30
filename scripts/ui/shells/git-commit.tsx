//! The Git view's message field and its one push button, and the block that says an operation failed.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { Glyph } from './git-glyphs'
import { trackedChanges, type Failure, type State } from './git-model'

// The field grows a line at a time from one to eight, then scrolls (16 pt lines).
const LINE = 16, MOST = 8

// What the button says and does now: Commit (something staged), Commit Tracked (nothing staged,
// tracked files changed), or off with why.
export function commitButton(state: State, message: string, busy: string | null) {
  const tracked = !state.staged.length && trackedChanges(state)
  const label = busy === 'commit' ? 'Committing…' : tracked ? 'Commit Tracked' : 'Commit'
  const why = !state.staged.length && !tracked ? 'Nothing to commit'
    : !message.trim() ? 'Write a message to commit' : busy ? null : ''
  return { label, tracked, off: why !== '', why: why || undefined }
}

export function Composer({ state, message, write, commit, busy }: {
  state: State; message: string; write: (text: string) => void
  commit: (amend: boolean) => void; busy: string | null
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const node = field.current
    if (!node) return
    node.style.height = `${LINE}px`
    node.style.height = `${Math.min(Math.max(node.scrollHeight, LINE), LINE * MOST)}px`
  }, [message])
  const where = state.detached || !state.branch ? '' : ` on "${state.branch}"`
  const button = commitButton(state, message, busy)
  return <div className="git-compose">
    <label className="field git-field">
      <textarea ref={field} rows={1} value={message} spellCheck aria-label="Commit message"
        placeholder={`Message (⌘↩ to commit${where})`} onChange={(event) => write(event.target.value)} />
    </label>
    <button type="button" className={`btn git-commit${button.off ? '' : ' go'}`} disabled={button.off}
      title={button.why} aria-busy={busy === 'commit' || undefined} onClick={() => commit(false)}>
      <span>{button.label}</span>
    </button>
  </div>
}

// The last operation's failure: its title, Git's own line, a hint, and the whole output on demand
// (its last 200 lines). It goes with the person's next operation or its close button.
export function Trouble({ failure, close }: { failure: Failure; close: () => void }) {
  const [open, setOpen] = useState(false)
  const output = failure.output.split(/\r?\n/).slice(-200).join('\n')
  return <div className="git-error" role="alert">
    <Glyph name="error" className="glyph git-error-mark" />
    <div className="git-error-words">
      <strong>{failure.title}</strong>
      {failure.line && <span className="git-error-line">{failure.line}</span>}
      {failure.hint && <span>{failure.hint}</span>}
      {!!output.trim() && <button type="button" className="btn git-error-more" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? 'Hide Output' : 'Show Output'}</button>}
      {open && <pre className="git-output" tabIndex={0}>{output}</pre>}
    </div>
    <button type="button" className="btn plain ico git-error-close" aria-label="Dismiss" title="Dismiss" onClick={close}>
      <Glyph name="close" />
    </button>
  </div>
}
