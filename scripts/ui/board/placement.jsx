//! Board geometry is read before the React commit and animated after it.
import React, { Component, createRef, useEffect, useRef, useState } from 'react'

const nodes = (root) => [...root.querySelectorAll('.card[data-id]')]
export function useDrag(board) {
  const [drag, setDrag] = useState({})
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

export class Placement extends Component {
  root = createRef()
  getSnapshotBeforeUpdate(previous) {
    if (this.props.dragging || previous.dragging) return null
    const cards = nodes(this.root.current)
    const focus = document.activeElement
    return {
      boxes: new Map(cards.map((card) => [card.dataset.id, card.getBoundingClientRect()])),
      focused: cards.includes(focus) ? focus.dataset.id : null,
    }
  }
  componentDidUpdate(previous, state, snapshot) {
    if (!snapshot) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const ease = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out'
    for (const card of nodes(this.root.current)) {
      const id = card.dataset.id
      if (snapshot.focused === id && document.activeElement === document.body) card.focus({ preventScroll: true })
      if (still || !card.animate) continue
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
  render() { return <main id="lanes" ref={this.root}>{this.props.children}</main> }
}
