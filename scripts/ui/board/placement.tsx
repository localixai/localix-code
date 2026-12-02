//! Board geometry is read before the React commit and animated after it.
import React, { Component, createRef, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { BoardModel, Card, Column } from './model'

const nodes = (root: HTMLElement | null): HTMLElement[] =>
  root ? [...root.querySelectorAll<HTMLElement>('.card[data-id]')] : []

/** A card being dragged: its id and height, and the column and card it would land before. */
interface Dragged {
  id?: string
  height?: number
  column?: Column
  before?: string | null
}

/** The drag in progress, and what the lanes and cards call as it moves. */
export interface Drag extends Dragged {
  start(e: DragEvent<HTMLElement>, id: string): void
  over(column: Column, before: string | null): void
  leave(column: Column): void
  end(): void
}

export function useDrag(board: BoardModel): Drag {
  const [drag, setDrag] = useState<Dragged>({})
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return {
    ...drag,
    start(e, id) {
      e.dataTransfer.setData('text/plain', id)
      e.dataTransfer.effectAllowed = 'move'
      board.hold('drag')
      const height = e.currentTarget.offsetHeight
      frame.current = requestAnimationFrame(() => setDrag({ id, height }))
    },
    over(column, before) {
      setDrag((state) => !state.id || (state.column === column && state.before === before) ?
        state : { ...state, column, before })
    },
    leave(column) {
      setDrag((state) => state.column === column ? { id: state.id, height: state.height } : state)
    },
    end() {
      cancelAnimationFrame(frame.current)
      setDrag({})
      board.release('drag')
    },
  }
}

interface PlacementProps {
  dragging: boolean
  /** The cards painted: a card new since the last list fades in. */
  revision: readonly Card[]
  children: ReactNode
}

/** Where each card was before a commit, and which one had the keyboard. */
interface Before {
  boxes: Map<string, DOMRect>
  focused: string | null
}

export class Placement extends Component<PlacementProps, object> {
  root = createRef<HTMLElement>()
  override getSnapshotBeforeUpdate(previous: Readonly<PlacementProps>): Before | null {
    if (this.props.dragging || previous.dragging) return null
    const cards = nodes(this.root.current)
    const focus = document.activeElement
    const focused = cards.find((card) => card === focus)
    return {
      boxes: new Map(cards.map((card) => [card.dataset.id ?? '', card.getBoundingClientRect()])),
      focused: focused?.dataset.id ?? null,
    }
  }
  override componentDidUpdate(previous: Readonly<PlacementProps>, _state: object, snapshot: Before | null) {
    if (!snapshot) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const ease = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out'
    for (const card of nodes(this.root.current)) {
      const id = card.dataset.id ?? ''
      if (snapshot.focused === id && document.activeElement === document.body) card.focus({ preventScroll: true })
      if (still || typeof card.animate !== 'function') continue
      const before = snapshot.boxes.get(id)
      if (!before) {
        if (this.props.revision !== previous.revision && previous.revision) {
          card.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
            { duration: 180, easing: ease })
        }
        continue
      }
      const after = card.getBoundingClientRect()
      const dx = before.left - after.left, dy = before.top - after.top
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        card.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }],
          { duration: 260, easing: ease })
      }
    }
  }
  override render() { return <main id="lanes" ref={this.root}>{this.props.children}</main> }
}
