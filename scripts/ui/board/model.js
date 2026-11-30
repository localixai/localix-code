//! Board snapshots, column vocabulary, and native action descriptions.
export const columns = Object.entries({
  backlog: 'Backlog', todo: 'Todo', doing: 'Doing', review: 'Review', done: 'Done', discarded: 'Discarded',
})
export const titles = Object.fromEntries(columns)
export const empty = {
  backlog: 'Ideas wait here until moved to Todo', todo: 'Cards ready for an agent',
  doing: 'Cards an agent is working on', review: 'Work waiting for you to accept',
  done: 'Cards you accepted', discarded: 'Cards given up',
}
export const waiting = (card) => card.column === 'backlog' || card.column === 'todo'
export const lastMove = (card) => card.history.findLast((step) => step.to)
export const since = (card) => lastMove(card)?.at || 0
export const closed = (card) => card.column === 'done' || card.column === 'discarded'
export const folded = (key, count) => count === 0 && ['backlog', 'review', 'done', 'discarded'].includes(key)
export const action = (op, card, fields) => ({ op, card: card.id, ...fields })
// A board shown inside a work session lists that session's cards while its filter is on.
export const ofSession = (cards, session) => session ? cards.filter((card) => card.session === session.id) : cards

export function createBoard() {
  let state = { key: '', project: '', limit: 1, now: 0, cards: [], agents: [], session: null, notice: null }
  let signature
  let queued
  const held = new Set()
  const listeners = new Set()
  const patch = (data) => {
    state = { ...state, ...data }
    listeners.forEach((listener) => listener())
  }
  function paint(next) {
    const key = JSON.stringify([next.key, next.project, next.limit, next.cards, next.agents, next.session])
    if (key === signature && next.now === state.now) return
    signature = key
    patch({ ...next, paintedAt: Date.now() })
  }
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    snapshot: () => state,
    frame(next) { if (held.size) queued = next; else paint(next) },
    hold(reason) { held.add(reason) },
    release(reason) {
      held.delete(reason)
      if (!held.size && queued) { const next = queued; queued = null; paint(next) }
    },
    refuse(text) { patch({ notice: { text } }) },
    dismiss() { patch({ notice: null }) },
  }
}

const colors = ['#0a84ff', '#bf5af2', '#ff9f0a', '#30b0c7', '#ff375f', '#5e5ce6', '#34c759', '#a2845e']
export function hue(name) {
  if (name === 'agent' || name === 'person') return 'var(--gray)'
  let hash = 7
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0
  return colors[hash % colors.length]
}

export function age(now, then) {
  const seconds = Math.max(0, now - then)
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86400)}d`
}

export function quick(card) {
  if (card.column === 'done') return ['Reopen', 'back', 'move', { to: 'todo' }]
  if (card.column === 'backlog') return ['Move to Todo', 'open', 'move', { to: 'todo' }]
  if (card.blocked) return ['Unblock', 'check', 'unblock']
  if (card.column === 'todo') return ['Run with an agent…', 'play']
  return null
}
