/**
 * The parts of an agent's sign-in sheet that show what its own sign-in in a server says: its lines
 * with their addresses as links the person already chose to follow, a field for a code the page
 * gave, and the lines folded under Details, since a person reads the steps, not a terminal.
 */
import { useState } from 'react'
import type { FormEvent } from 'react'

const URL_IN = /(https?:\/\/[^\s'"<>]+)/

/** A line with its web addresses as links the person already chose to follow. */
function Line({ text }: { readonly text: string }) {
  const parts = text.split(URL_IN)
  return (
    <span className="phone-signin-line">
      {parts.map((part, at) =>
        at % 2 === 1 ? (
          <a key={at} href={part} data-lx-asked="">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </span>
  )
}

export function Answer({ send }: { readonly send: (text: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (text.trim() === '') return
    void send(text.trim()).then(() => setText(''))
  }
  return (
    <form className="flex gap-2" onSubmit={submit} noValidate>
      <input
        className="lx-input min-w-0 flex-1"
        aria-label="Code"
        placeholder="Paste a code"
        value={text}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="phone-primary phone-small">
        Send
      </button>
    </form>
  )
}

/** The agent's own lines, folded: a person opens them when something needs a closer look. */
export function Details({ lines }: { readonly lines: readonly string[] }) {
  const [open, setOpen] = useState(false)
  if (lines.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="phone-quiet-link"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide details' : 'Details'}
      </button>
      {open ? (
        <div className="phone-signin" aria-live="polite">
          {lines.map((line, at) => (
            <Line key={at} text={line} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** The first address the agent's sign-in gave, to open again. */
export function firstUrl(lines: readonly string[]): string | null {
  for (const line of lines) {
    const found = URL_IN.exec(line)
    if (found?.[1]) return found[1]
  }
  return null
}
