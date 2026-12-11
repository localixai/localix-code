//! The window's dialog (dialog.rs): one look for everything the app asks or announces, every word
//! set as text. `DLG(dialog)` shows it, `DLG(null)` takes it away; the answer goes back as
//! `dialog yes`, `dialog other` (a question's second act, its third button) or `dialog no`, a yes
//! with what was typed into its fields after it as one JSON object.
import React, { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'

/** A point of what the dialog's question does. */
type Note = { item: string }

/** One thing the dialog needs typed (`kind::Field`). */
interface Field {
  name: string
  label: string
  hint: string
  secret: boolean
  required: boolean
}

/** The picture in the dialog's mark. */
type Mark = 'ask' | 'app'

/** A dialog as the app sends it (`dialog.rs`, `Dialog`). */
export interface Dialog {
  mark: Mark
  /** What the mark is about: `accent`, `danger` (it cannot be undone) or `neutral`. */
  tone: 'accent' | 'danger' | 'neutral'
  /** The version that runs and the one on offer, rolled from one to the other under the mark. */
  title: string
  detail: string
  heading: string
  notes: Note[]
  fields: Field[]
  yes: string
  other: string | null
  no: string
  /** The person asked for it just now, so it takes the keys. */
  asked: boolean
}

const marks: Record<Mark | 'up', [tag: 'path' | 'rect', attrs: Record<string, string | number>][]> =
  {
    ask: [
      ['path', { d: 'M6 6.2a2 2 0 1 1 3.1 1.7c-.7.5-1.1.9-1.1 1.7' }],
      ['path', { d: 'M8 11.9v.1' }],
    ],
    app: [
      ['rect', { x: 2.5, y: 3, width: 11, height: 10, rx: 1.6 }],
      ['path', { d: 'M2.5 6h11M6 6v7' }],
    ],
    up: [['path', { d: 'M8 12.5v-9M4.5 7 8 3.5 11.5 7' }]],
  }

const say = (text: string) => window.ipc?.postMessage(text)

function Glyph({ name }: { name: Mark | 'up' }) {
  return (
    <svg viewBox="0 0 16 16">
      {(marks[name] ?? marks.ask).map(([Tag, attrs], at) => (
        <Tag key={at} {...attrs} />
      ))}
    </svg>
  )
}

// The stage: the mark in its ring, and for news the arrow and the version.
function Stage({ dialog }: { dialog: Dialog }) {
  return (
    <div className="stage" aria-hidden="true">
      <span className="mark">
        <svg viewBox="0 0 100 100" className="ring">
          <circle cx={50} cy={50} r={46} pathLength={1} className="track" />
          <circle cx={50} cy={50} r={46} pathLength={1} className="fill" />
        </svg>
        <span className="tile">
          <Glyph name={dialog.mark} />
        </span>
      </span>
    </div>
  )
}

function Notes({ dialog }: { dialog: Dialog }) {
  return (
    <section className="notes" aria-label={dialog.heading} tabIndex={0}>
      <h3>{dialog.heading}</h3>
      {dialog.notes.map((note, at) => (
        <div key={at} className="pt">
          {note.item}
        </div>
      ))}
    </section>
  )
}

function Card({ dialog }: { dialog: Dialog }) {
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const yes = useRef<HTMLButtonElement>(null)
  // A dialog the person asked for takes the keys: in its first field, else on the button that
  // does it.
  useLayoutEffect(() => {
    if (dialog.asked) (inputs.current[0] ?? yes.current)?.focus()
  }, [])
  // A yes waits for what is required: the keys go to the first field left empty.
  function answer() {
    const fields = inputs.current.filter((input) => input !== null)
    const empty = fields.find((input) => input.required && !input.value.trim())
    if (empty) return empty.focus()
    if (!fields.length) return say('dialog yes')
    const given: Record<string, string> = {}
    for (const input of fields) if (input.value.trim()) given[input.name] = input.value.trim()
    say('dialog yes ' + JSON.stringify(given))
  }
  return (
    <div
      className="card"
      data-tone={dialog.tone}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="dlg-t"
      aria-describedby="dlg-d"
    >
      <Stage dialog={dialog} />
      <div className="says">
        <h2 id="dlg-t">{dialog.title}</h2>
        <p id="dlg-d">{dialog.detail}</p>
      </div>
      {dialog.notes.length > 0 && <Notes dialog={dialog} />}
      {/* What it needs typed: a field each, its name over it. */}
      {dialog.fields.length > 0 && (
        <div className="fields">
          {dialog.fields.map((field, at) => (
            <label key={at}>
              <span>{field.label}</span>
              <span className="field">
                <input
                  ref={(node) => {
                    inputs.current[at] = node
                  }}
                  type={field.secret ? 'password' : 'text'}
                  name={field.name}
                  placeholder={field.hint}
                  required={field.required}
                  autoComplete="off"
                  spellCheck={false}
                />
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="acts">
        {/* A second act stands apart on the left, quiet, away from Cancel and the act asked about. */}
        {dialog.other && (
          <button className="btn other" onClick={() => say('dialog other')}>
            {dialog.other}
          </button>
        )}
        <button className="btn" onClick={() => say('dialog no')}>
          {dialog.no}
        </button>
        <button className="btn go" id="dlg-yes" ref={yes} onClick={answer}>
          {dialog.yes}
        </button>
      </div>
    </div>
  )
}

let shown: { sig: string; root: Root; node: HTMLElement } | null = null

/** Shows `dialog`, the same one again changing nothing, or takes the one shown away (`null`). */
export function showDialog(dialog: Dialog | null) {
  const sig = JSON.stringify(dialog)
  if (sig === (shown?.sig ?? 'null')) return
  shown?.root.unmount()
  shown?.node.remove()
  shown = null
  if (!dialog) return
  const node = document.createElement('div')
  node.id = 'dlg'
  document.body.append(node)
  const root = createRoot(node)
  // Drawn at once, as the app reads the dialog back the moment it has asked for it.
  flushSync(() => root.render(<Card dialog={dialog} />))
  shown = { sig, root, node }
}

// While a dialog is up the keys are its own: Escape is its Cancel, Return in a field is
// the one that does it, and Tab stays within it.
document.addEventListener(
  'keydown',
  (event) => {
    const root = document.getElementById('dlg')
    if (!root) return
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      say('dialog no')
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      document.getElementById('dlg-yes')?.click()
    } else if (event.key === 'Tab') {
      const stops = [...root.querySelectorAll<HTMLElement>('button,.notes,input')]
      const focus = document.activeElement
      const at = stops.findIndex((stop) => stop === focus)
      event.preventDefault()
      stops[(at + (event.shiftKey ? stops.length - 1 : 1) + stops.length) % stops.length]?.focus()
    }
  },
  true,
)
