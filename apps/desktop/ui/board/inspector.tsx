//! The inspector owns local edits while the board keeps receiving snapshots.
import React, { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from 'react'
import type { Controls } from './controls'
import { type Action, type Card, age, titles, waiting } from './model'
import { Avatar, BoardButton, Icon, Owner } from './ui'

const modifiedEnter = (e: KeyboardEvent) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing

type FieldProps = { card: Card; field: 'title' | 'note'; act: (action: Action) => void }
  & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'onKeyDown' | 'onBlur'>

function EditorField({ card, field, act, ...props }: FieldProps) {
  const value = card[field] || ''
  const [draft, setDraft] = useState(value)
  const input = useRef<HTMLTextAreaElement>(null)
  const title = field === 'title'
  useLayoutEffect(() => {
    if (document.activeElement !== input.current) setDraft(value)
  }, [value])
  useLayoutEffect(() => {
    const node = input.current
    if (!title || !node) return
    const fit = () => { node.style.height = 'auto'; node.style.height = `${node.scrollHeight}px` }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [title, draft])
  return <textarea {...props} ref={input} value={draft} onChange={(e) => setDraft(e.target.value)}
    onKeyDown={(e) => {
      if (title && e.key === 'Enter' && !e.nativeEvent.isComposing) {
        e.preventDefault()
        e.currentTarget.blur()
      }
    }} onBlur={() => {
      if (title && !draft.trim()) setDraft(value)
      else if (draft.trim() !== value) {
        act(title ? { op: 'edit', card: card.id, title: draft } : { op: 'edit', card: card.id, note: draft })
      }
    }} />
}

interface WriterProps {
  card: Card
  op: 'return' | 'comment'
  label: string
  button: string
  act: (action: Action) => void
  done?: () => void
  focus?: boolean
}

function Writer({ card, op, label, button, act, done, focus }: WriterProps) {
  const [draft, setDraft] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { if (focus) input.current?.focus() }, [focus])
  const send = () => {
    if (!draft.trim()) return
    act({ op, card: card.id, text: draft.trim() })
    setDraft('')
    done?.()
  }
  return <div>
    <textarea ref={input} rows={3} aria-label={label} placeholder={label} value={draft}
      onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
        if (modifiedEnter(e)) { e.preventDefault(); send() }
      }} />
    <div className="row" style={{ marginTop: 6 }}><span className="hint" style={{ marginRight: 'auto' }}>⌘↩ sends</span>
      <button type="button" className="btn go" onClick={send}>{button}</button>
    </div>
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="sec" aria-label={title}><span className="section-label">{title}</span>{children}</section>
}

function History({ card, now }: { card: Card; now: number }) {
  return <ul className="history">{card.history.slice().reverse().map((step, i) => {
    const elapsed = age(now, step.at)
    return <li key={card.history.length - i}>
      <Avatar name={step.by} />
      <span><b>{step.by === 'person' ? 'You' : step.by}</b>
        {step.to ? ` moved it to ${titles[step.to]}` : ' wrote'} · {elapsed === 'now' ? 'just now' : `${elapsed} ago`}</span>
      {step.text && <span className="said">{step.text}</span>}
    </li>
  })}</ul>
}

function Header({ card, removing, controls }: { card: Card; removing: boolean; controls: Controls }) {
  return <div className="top">
    <span className="id">{card.id}</span>
    <button type="button" className="status" data-col={card.column} title="Move the card to another column"
      aria-haspopup="menu" onClick={(e) => controls.moveMenu(card, e.currentTarget)}>
      <span className="dot" />{titles[card.column]}<Icon name="chevron" size={10} />
    </button>
    <Owner card={card} /><span className="gap" />
    {waiting(card) && <BoardButton icon="play" size={13} title="Run with an agent…" label={`Run ${card.id} with an agent`}
      aria-haspopup="menu" onClick={(e) => controls.run(card, e.currentTarget)} />}
    {removing ? <button type="button" className="btn danger" onClick={() => {
      controls.act({ op: 'remove', card: card.id }); controls.close()
    }}><Icon name="trash" />Delete</button> :
      <BoardButton icon="trash" size={13} title="Delete card" label={`Delete ${card.id}`}
        onClick={() => controls.arm(card.id)} />}
    <BoardButton icon="close" label="Close" title="Close (Esc)" onClick={controls.close} />
  </div>
}

interface InspectorProps {
  card: Card | undefined
  returning: boolean
  removing: boolean
  now: number
  controls: Controls
}

export function Inspector({ card, returning, removing, now, controls }: InspectorProps) {
  return <aside id="card" className={card ? 'on' : ''} aria-hidden={!card} data-open={card?.id || ''}>
    {card && <React.Fragment key={card.id}>
      <Header card={card} removing={removing} controls={controls} />
      <div className="body">
        <EditorField card={card} field="title" act={controls.act} className="title" rows={1} aria-label="Title" />
        {card.blocked && <Section title="Blocked"><div className="box blocked">{card.blocked}</div>
          <div className="row" style={{ marginTop: 6 }}><button type="button" className="btn"
            onClick={() => controls.act({ op: 'unblock', card: card.id })}>Unblock</button></div>
        </Section>}
        {card.column === 'review' && <Section title="Handed In">
          {card.result && <div className="box">{card.result}</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn go" onClick={() => controls.act({ op: 'accept', card: card.id })}>
              <Icon name="check" size={11} />Accept
            </button>
            {!returning && <button type="button" className="btn" onClick={() => controls.open(card.id, true)}>Send Back…</button>}
          </div>
        </Section>}
        {card.column === 'review' && returning && <Section title="What Is Still Wrong">
          <Writer card={card} op="return" label="The agent reads this; the card goes back to the top of Todo." button="Send Back"
            act={controls.act} done={controls.finishReturn} focus />
        </Section>}
        <Section title="Note"><EditorField card={card} field="note" act={controls.act} rows={4} aria-label="Note"
          placeholder="What it is about, and how to tell it is done" /></Section>
        {card.tab && <Section title="About"><div className="box">Tab {card.tab}</div></Section>}
        <Section title="Comment"><Writer card={card} op="comment" label="The agent reads this." button="Comment"
          act={controls.act} /></Section>
        <Section title="History"><History card={card} now={now} /></Section>
      </div>
    </React.Fragment>}
  </aside>
}
