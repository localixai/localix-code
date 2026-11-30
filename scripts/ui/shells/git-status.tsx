//! The sidebar's Git view of the shown project: what the host tells it, drawn, and what the person asks, posted.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { BranchRow, type Op } from './git-branch'
import { ChangeTree, type Ask } from './change-tree'
import { Composer, Trouble, commitButton } from './git-commit'
import { newer, rows as rowsOf, target, type Failure, type Row, type State } from './git-model'

type Picture = (name: string) => string | null

// The person's own: drafts by project (kept across states and projects), and the view's shape.
const drafts = new Map<string, string>()
const LIST = 'git-view-list'
const stored = () => { try { return localStorage.getItem(LIST) === '1' } catch { return false } }
const store = (list: boolean) => { try { localStorage.setItem(LIST, list ? '1' : '0') } catch { /* kept in memory */ } }
const said = (failure: Failure) => `${failure.title}\n${failure.line}\n${failure.output}`

function GitView({ project, state, tells, picture, say }: {
  project: string; state: State; tells: number; picture: Picture; say: (text: string) => void
}) {
  const [message, setMessage] = useState(() => drafts.get(project) ?? '')
  const [closed, setClosed] = useState(() => new Set<string>())
  const [pick, setPick] = useState<string | null>(null)
  const [list, setListed] = useState(stored)
  const [dismissed, setDismissed] = useState<string | null>(null)
  // An operation posted and not yet answered (by the count of states told when it was asked):
  // the next state, whatever it says, ends it.
  const [asked, setAsked] = useState<number | null>(null)
  const committing = useRef<{ head: string | null; error: string | null } | null>(null)
  const place = useRef(0)
  const rows = useMemo(() => rowsOf(state, list, closed), [state, list, closed])
  const busy = state.busy ?? (asked === tells ? 'asked' : null)
  // A pick that left (its file staged, say) goes to the row now in its place.
  const at = rows.findIndex((row) => row.key === pick)
  if (at >= 0) place.current = at
  const shownPick = at >= 0 ? pick : pick !== null && rows.length ? rows[Math.min(place.current, rows.length - 1)].key : null
  // A commit asked for ends when HEAD moves (the field empties) or an error is told (it stays).
  useEffect(() => {
    const was = committing.current
    if (!was || state.busy === 'commit') return
    if (state.error && said(state.error) !== was.error) committing.current = null
    else if (state.head !== was.head) {
      committing.current = null
      write('')
    }
  }, [state])
  function write(text: string) {
    drafts.set(project, text)
    setMessage(text)
  }
  // An operation; all but opening a file are answered with a state, which ends `asked`.
  function does(op: Op) {
    if (state.error) setDismissed(said(state.error))
    if (op.op !== 'open') setAsked(tells)
    say(`git do ${JSON.stringify(op)}`)
  }
  function commit(amend: boolean) {
    if (!amend && commitButton(state, message, busy).off) return
    committing.current = { head: state.head, error: state.error && said(state.error) }
    does({ op: 'commit', message: message.trim(), amend, tracked: !amend && !state.staged.length })
  }
  function ask(what: Ask, row: Row) {
    if (what === 'toggle') {
      const next = new Set(closed)
      if (!next.delete(row.key)) next.add(row.key)
      return setClosed(next)
    }
    if (what === 'diff' || what === 'open') {
      const path = target(row)
      if (path === null) return
      return what === 'diff' ? say(`git diff ${JSON.stringify(path)}`) : does({ op: 'open', path })
    }
    if (row.kind === 'group') {
      if (row.group === 'conflicts') return does({ op: what, paths: state.conflicts.map((entry) => entry.path) })
      return does({ op: `${what}-all` })
    }
    does({ op: what, paths: [target(row)] })
  }
  function setList(next: boolean) {
    store(next)
    setListed(next)
  }
  function keyed(event: React.KeyboardEvent) {
    if (!event.metaKey || event.key !== 'Enter' || event.altKey || event.ctrlKey) return
    event.preventDefault()
    commit(event.shiftKey)
  }
  const failure = state.error && said(state.error) !== dismissed ? state.error : null
  const empty = !state.conflicts.length && !state.staged.length && !state.changes.length
  return <div className="git-body" onKeyDown={keyed}>
    <BranchRow state={state} busy={busy} does={does} list={list} setList={setList} amend={() => commit(true)}
      refresh={() => say('git refresh')} />
    <Composer state={state} message={message} write={write} commit={commit} busy={busy} />
    {failure && <Trouble key={said(failure)} failure={failure} close={() => setDismissed(said(failure))} />}
    {empty ? <p className="empty" role="status">No Changes</p>
      : <ChangeTree rows={rows} pick={shownPick} setPick={setPick} ask={ask} list={list} busy={!!busy}
        more={state.more} picture={picture} />}
  </div>
}

// The view when there is no repository to show: the side's one quiet line, centred in the
// panel as the other views' are, and under it the way on where there is one.
function Quiet({ words, init }: { words: string; init?: () => void }) {
  return <div className="git-body">
    <div className="side-band pane-seam" />
    <div className="git-quiet">
      <p className="empty" role="status">{words}</p>
      {init && <button type="button" className="btn git-init" onClick={init}>Initialize Repository</button>}
    </div>
  </div>
}

// The view, mounted once in the side's Git panel. The host tells it `Git(project, state)`; it
// reads when it comes into sight and says when it leaves, so the host watches only while seen.
export function mountGit(node: HTMLElement, picture: Picture = () => null) {
  let root: ReturnType<typeof createRoot> | undefined
  let project = '', shown = false, tells = 0
  // Undefined: nothing told yet; null: no project.
  let told: State | null | undefined
  const say = (text: string) => post(text)
  function paint() {
    if (!shown) return
    root ??= createRoot(node)
    // Until the first read answers the panel stays empty, as Files does while it lists: a line
    // shown for a moment and then replaced would only flicker.
    const view = told === null ? <Quiet words="No Project Open" />
      : told === undefined ? null
        : told.repo === 'none' ? <Quiet words="No Git Repository"
          init={() => say(`git do ${JSON.stringify({ op: 'init' })}`)} />
          : told.repo === 'no-git' ? <Quiet words="Git Is Not Installed" />
            : <GitView key={project} project={project} state={told} tells={tells} picture={picture} say={say} />
    flushSync(() => root?.render(view))
  }
  function read() {
    paint()
    say('git refresh')
  }
  return {
    repaint: paint,
    visible(next: boolean) {
      if (next === shown) return
      shown = next
      if (shown) read()
      else say('git hidden')
    },
    // The shown project changed: what was told of the last one goes, and the new one is read.
    project(next: string) {
      if (project === next) return
      project = next
      told = undefined
      if (shown) read()
    },
    tell(key: string, next: State | null) {
      if (key !== project) {
        project = key
        told = undefined
      }
      tells++
      if (next && told && !newer(told, next)) return paint()
      told = next
      paint()
    },
  }
}

Object.assign(window, { mountGit })
