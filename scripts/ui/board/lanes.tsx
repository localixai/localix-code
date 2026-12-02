//! Lanes own card position, keyboard navigation and the declarative drag slot.
import React, { Fragment, useRef, type DragEvent, type KeyboardEvent } from 'react'
import { nth } from '../shared/nth'
import type { Controls } from './controls'
import { type Card as CardData, type Column, age, columns, empty, lastMove, quick, since } from './model'
import type { Drag } from './placement'
import { BoardButton, Icon, Owner } from './ui'

const positions = columns.map(([key]) => key)
const sideways: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 }
const upright: Record<string, number> = { ArrowUp: -1, ArrowDown: 1 }

function cardKey(e: KeyboardEvent<HTMLElement>, card: CardData, controls: Controls) {
  if (e.target !== e.currentTarget || e.nativeEvent.isComposing) return
  const side = sideways[e.key] || 0
  const vertical = upright[e.key] || 0
  const here = e.currentTarget
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault(); controls.open(card.id)
  } else if (e.key === 'Backspace') {
    e.preventDefault(); controls.open(card.id); controls.arm(card.id)
  } else if (side || vertical) {
    e.preventDefault()
    if (e.altKey && side) {
      const to = positions[positions.indexOf(card.column) + side]
      if (to) controls.move(card.id, to)
    } else if (vertical) {
      const list = [...here.parentElement?.querySelectorAll<HTMLElement>('.card') ?? []]
      list[list.indexOf(here) + vertical]?.focus()
    } else {
      const lanes = [...here.closest('main')?.querySelectorAll('.lane') ?? []]
      const lane = here.closest('.lane')
      for (let i = (lane ? lanes.indexOf(lane) : -1) + side; i >= 0 && i < lanes.length; i += side) {
        const target = nth(lanes, i).querySelector<HTMLElement>('.card')
        if (target) { target.focus(); break }
      }
    }
  }
}

function Quick({ card, controls }: { card: CardData; controls: Controls }) {
  const offer = quick(card)
  if (!offer || card.column === 'review') return null
  const [label, icon, asks] = offer
  return <BoardButton icon={icon} size={11} className="quick" tabIndex={-1} title={label}
    label={`${label} (${card.id})`} aria-haspopup={asks ? undefined : 'menu'} onClick={(e) => {
      e.stopPropagation()
      if (asks) controls.act(asks)
      else controls.run(card, e.currentTarget)
    }} />
}

function ReviewActions({ card, controls }: { card: CardData; controls: Controls }) {
  return <div className="acts">
    <BoardButton className="act ok" icon="check" size={13} title="Accept" label={`Accept ${card.id}`}
      onClick={(e) => { e.stopPropagation(); controls.act({ op: 'accept', card: card.id }) }} />
    <BoardButton className="act no" icon="back" size={13} title="Send back…" label={`Send ${card.id} back`}
      onClick={(e) => { e.stopPropagation(); controls.open(card.id, true) }} />
  </div>
}

function Card({ card, now, controls, drag, selected }:
  { card: CardData; now: number; controls: Controls; drag: Drag; selected: boolean }) {
  const last = lastMove(card)
  const back = card.column === 'todo' && last?.by === 'person' && last.to === 'todo' && last.text
  const review = card.column === 'review'
  const className = ['card', selected && 'sel', drag.id === card.id && 'dragging',
    !review && quick(card) && 'quick-on'].filter(Boolean).join(' ')
  return <div className={className} draggable tabIndex={0} role="button" data-id={card.id} data-col={card.column}
    aria-label={`${card.id}: ${card.title}`} aria-keyshortcuts="Enter Alt+ArrowLeft Alt+ArrowRight"
    onClick={() => controls.open(card.id)} onKeyDown={(e) => cardKey(e, card, controls)}
    onContextMenu={(e) => { e.preventDefault(); controls.menu(card, e.clientX, e.clientY) }}
    onDragStart={(e) => drag.start(e, card.id)} onDragEnd={drag.end}>
    {card.blocked && <span className="edge" />}
    <div className="t">{card.title}</div>
    {card.blocked && <div className="note blocked"><b>Blocked: </b>{card.blocked}</div>}
    {back && <div className="note back"><b>Sent back: </b>{back}</div>}
    {review && card.result && <div className="note done"><b>Handed in: </b>{card.result}</div>}
    {review && <ReviewActions card={card} controls={controls} />}
    <div className="m"><span className="id">{card.id}</span><Owner card={card} />
      <span className="age">{age(now, since(card))}</span></div>
    <Quick card={card} controls={controls} />
  </div>
}

function target(list: HTMLElement | null, y: number, id: string): string | null {
  if (!list) return null
  const slot = list.querySelector('.slot')
  const candidates = [...list.querySelectorAll<HTMLElement>('.card')].filter((card) => card.dataset.id !== id)
  return candidates.find((card) => {
    const box = card.getBoundingClientRect()
    const margin = !slot ? 0 : slot.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING ? 6 : -6
    return y < box.top + box.height / 2 + margin
  })?.dataset.id ?? null
}

interface LaneProps {
  column: Column
  title: string
  cards: CardData[]
  folded: boolean
  now: number
  limit: number
  selected: string | undefined
  controls: Controls
  drag: Drag
}

export function Lane({ column, title, cards, folded, now, limit, selected, controls, drag }: LaneProps) {
  const list = useRef<HTMLDivElement>(null)
  const count = cards.length
  const shown = column === 'done' ? cards.slice().sort((a, b) => since(b) - since(a)).slice(0, 40) : cards
  const over = drag.column === column
  const events = {
    onDragOver(e: DragEvent<HTMLElement>) {
      if (!drag.id) return
      e.preventDefault()
      drag.over(column, target(list.current, e.clientY, drag.id))
    },
    onDragLeave(e: DragEvent<HTMLElement>) {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) drag.leave(column)
    },
    onDrop(e: DragEvent<HTMLElement>) {
      if (!drag.id) return
      e.preventDefault()
      controls.move(drag.id, column, target(list.current, e.clientY, drag.id))
      drag.end()
    },
  }
  const slot = over && <div key={`slot:${column}`} className="slot enter" style={{ height: drag.height }} />
  if (folded) return <button type="button" className={`rail${over ? ' over' : ''}`} data-col={column}
    title={`Show ${title}`} aria-label={`Show ${title} (${count})`} onClick={() => controls.fold(column, false)} {...events}>
    <Icon name="open" size={11} /><span className="dot" /><span className="v">{title}</span>
    {count > 0 && <span className="n">{count}</span>}
  </button>
  return <section className={`lane${over ? ' over' : ''}`} data-col={column} aria-label={`${title}, ${count}`} {...events}>
    <h2 aria-label={`${title}, ${count}`}><span className="dot" />{title}<span className="n">{count}</span>
      <span className="end">
        {column === 'doing' && <button type="button" className="pill" title="Change how many cards a worker may hold in Doing"
          onClick={() => controls.act({ op: 'limit', limit: limit >= 3 ? 1 : limit + 1 })}>{limit} each</button>}
        <BoardButton className="fold" label={`Fold ${title}`} icon="fold" size={11}
          onClick={() => controls.fold(column, true)} />
      </span>
    </h2>
    <div className="list" data-col={column} ref={list}>
      {shown.map((card) => <Fragment key={card.id}>
        {over && drag.before === card.id && slot}
        <Card card={card} now={now} controls={controls} selected={selected === card.id} drag={drag} />
      </Fragment>)}
      {!shown.length && <div className="empty">{empty[column]}</div>}
      {over && !drag.before && slot}
    </div>
  </section>
}
