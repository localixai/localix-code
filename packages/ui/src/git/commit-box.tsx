/**
 * The Git panel's message field and its one commit button under it, both the panel's width, as
 * the desktop's: the field grows a line at a time to eight, then scrolls; ⌘ or Ctrl with Return
 * commits, with Shift amends; and the block that says the last operation failed, its title,
 * Git's own line, a hint and the whole output on demand, gone with its close button.
 */
import type { KeyboardEvent } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'

import type { Failure, GitOp, State } from '@localix-code/view/git'
import { commitButton } from '@localix-code/view/git'

import { Button, IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { touchFirst } from '../lib/caret.ts'

/** One line of the field, and the most lines it grows to before it scrolls. */
const LINE = 18
const MOST = 8

/** The commit `message` asks now, `amend` or not; none while the button is off. */
export function commitOf(state: State, message: string, amend: boolean): GitOp | null {
  if (!amend && commitButton(state, message, null).off) return null
  const tracked = !amend && state.staged.length === 0
  return { op: 'commit', message: message.trim(), amend, tracked }
}

export interface CommitBoxProps {
  readonly state: State
  readonly message: string
  readonly write: (text: string) => void
  readonly commit: (amend: boolean) => void
  readonly busy: string | null
}

export function CommitBox(props: CommitBoxProps) {
  const { state, message, write, commit, busy } = props
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const node = field.current
    if (node === null) return
    // The field is content-box: its height leaves out the padding its scroll height counts.
    const style = getComputedStyle(node)
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    node.style.height = `${LINE}px`
    node.style.height = `${Math.min(Math.max(node.scrollHeight - padding, LINE), LINE * MOST)}px`
  }, [message])
  const button = commitButton(state, message, busy)
  function pressed(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.altKey) return
    event.preventDefault()
    commit(event.shiftKey)
  }
  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={field}
        rows={1}
        value={message}
        spellCheck
        aria-label="Commit message"
        placeholder={touchFirst() ? 'Message' : 'Message (⌘↩ to commit)'}
        onChange={(event) => write(event.target.value)}
        onKeyDown={pressed}
        className="lx-input box-content! min-h-0! w-auto! resize-none! py-2! font-[inherit] text-xs leading-[18px] pointer-coarse:text-base"
      />
      <Button
        look={button.off ? 'quiet' : 'ink'}
        block
        disabled={button.off}
        title={button.why}
        aria-busy={busy === 'commit' || undefined}
        onClick={() => commit(false)}
      >
        {button.label}
      </Button>
    </div>
  )
}

/** Git's output kept to show: its last lines. */
const KEPT = 200

export function FailureBlock(props: { readonly failure: Failure; readonly close: () => void }) {
  const { failure, close } = props
  const [open, setOpen] = useState(false)
  const output = failure.output.split(/\r?\n/).slice(-KEPT).join('\n')
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs"
    >
      <span className="mt-0.5 text-destructive">
        <Icon name="warn" size={14} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="font-medium text-foreground">{failure.title}</strong>
        {failure.line ? (
          <span className="font-mono text-2xs break-words text-text-soft">{failure.line}</span>
        ) : null}
        {failure.hint ? <span className="text-text-soft">{failure.hint}</span> : null}
        {output.trim() === '' ? null : (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="self-start p-0 text-xs text-text-faint underline-offset-2 hover:text-foreground hover:underline"
          >
            {open ? 'Hide Output' : 'Show Output'}
          </button>
        )}
        {open ? (
          <pre
            tabIndex={0}
            className="m-0 mt-1 max-h-48 overflow-auto rounded-md bg-foreground/[0.04] p-2 font-mono text-2xs whitespace-pre text-text-soft"
          >
            {output}
          </pre>
        ) : null}
      </div>
      <IconButton icon="cross" label="Dismiss" size="sm" onClick={close} />
    </div>
  )
}
