//! The sidebar's Git view of the shown project: what the host tells it, drawn, and what the person asks, posted.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { BranchRow, type Op } from './git-branch'
import { RepoPicker } from './git-repos'
import { ChangeTree, type Ask } from './change-tree'
import { Composer, Trouble } from './git-commit'
import {
  commitButton,
  hasCommit,
  newer,
  rows as rowsOf,
  target,
  type Failure,
  type Row,
  type State,
} from '@localix-code/view/git'
import { nth } from '../shared/nth'

type Picture = (name: string) => string | null

// The person's own: drafts by repository (kept across states and projects), the view's shape, and
// the repository picked in each project that holds several.
const drafts = new Map<string, string>()
const LIST = 'git-view-list'
const stored = () => {
  try {
    return localStorage.getItem(LIST) === '1'
  } catch {
    return false
  }
}
const store = (list: boolean) => {
  try {
    localStorage.setItem(LIST, list ? '1' : '0')
  } catch {
    /* kept in memory */
  }
}
const PICKED = 'git-view-repo:'
const picked = (project: string) => {
  try {
    return localStorage.getItem(PICKED + project)
  } catch {
    return null
  }
}
const keep = (project: string, folder: string) => {
  try {
    localStorage.setItem(PICKED + project, folder)
  } catch {
    /* the view's own */
  }
}
// A path of the repository shown, as the project names it: `src/a.rs` of `api` is `api/src/a.rs`.
const under = (at: string | undefined, path: string) => (at ? `${at}/${path}` : path)
const said = (failure: Failure) => `${failure.title}\n${failure.line}\n${failure.output}`

function GitView({
  project,
  state,
  tells,
  picture,
  say,
  pickRepo,
}: {
  project: string
  state: State
  tells: number
  picture: Picture
  say: (text: string) => void
  pickRepo: (folder: string) => void
}) {
  const draft = `${project}:${state.at ?? ''}`
  const [message, setMessage] = useState(() => drafts.get(draft) ?? '')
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
  const shownPick =
    at >= 0
      ? pick
      : pick !== null && rows.length
        ? nth(rows, Math.min(place.current, rows.length - 1)).key
        : null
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
    drafts.set(draft, text)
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
      return what === 'diff'
        ? say(`git diff ${JSON.stringify(under(state.at, path))}`)
        : does({ op: 'open', path })
    }
    if (row.kind === 'group') {
      if (row.group === 'conflicts')
        return does({ op: what, paths: state.conflicts.map((entry) => entry.path) })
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
  return (
    <div className="git-body" onKeyDown={keyed}>
      <BranchRow
        state={state}
        busy={busy}
        does={does}
        list={list}
        setList={setList}
        amend={() => commit(true)}
        refresh={() => say('git refresh')}
        picker={
          <RepoPicker repos={state.repos ?? []} at={state.at ?? ''} pick={pickRepo} off={!!busy} />
        }
      />
      {hasCommit(state) && (
        <Composer state={state} message={message} write={write} commit={commit} busy={busy} />
      )}
      {failure && (
        <Trouble key={said(failure)} failure={failure} close={() => setDismissed(said(failure))} />
      )}
      {empty ? (
        <p className="empty" role="status">
          No Changes
        </p>
      ) : (
        <ChangeTree
          rows={rows}
          pick={shownPick}
          setPick={setPick}
          ask={ask}
          list={list}
          busy={!!busy}
          more={state.more}
          picture={picture}
        />
      )}
    </div>
  )
}

// The view when there is no repository to show: the side's one quiet line, centred in the
// panel as the other views' are, and under it the way on where there is one.
function Quiet({
  words,
  init,
  picker,
}: {
  words: string
  init?: () => void
  picker?: React.ReactNode
}) {
  return (
    <div className="git-body">
      <div className="side-band">{picker}</div>
      <div className="git-quiet">
        <p className="empty" role="status">
          {words}
        </p>
        {init && (
          <button type="button" className="btn git-init" onClick={init}>
            Initialize Repository
          </button>
        )}
      </div>
    </div>
  )
}

// The view, mounted once in the side's Git panel. The host tells it `Git(project, state)`; it
// reads when it comes into sight and says when it leaves, so the host watches only while seen.
export function mountGit(node: HTMLElement, picture: Picture = () => null) {
  let root: ReturnType<typeof createRoot> | undefined
  let project = '',
    shown = false,
    tells = 0
  // Undefined: nothing told yet; null: no project.
  let told: State | null | undefined
  const say = (text: string) => post(text)
  // A repository picked in the band: kept for the project, and shown.
  function pick(folder: string) {
    keep(project, folder)
    say(`git repo ${JSON.stringify(folder)}`)
  }
  function paint() {
    if (!shown) return
    root ??= createRoot(node)
    // Until the first read answers the panel stays empty, as Files does while it lists: a line
    // shown for a moment and then replaced would only flicker.
    const picker = told ? (
      <RepoPicker repos={told.repos ?? []} at={told.at ?? ''} pick={pick} />
    ) : null
    const view =
      told === null ? (
        <Quiet words="No Project Open" />
      ) : told === undefined ? null : told.repo === 'none' ? (
        <Quiet
          words="No Git Repository"
          picker={picker}
          init={() => say(`git do ${JSON.stringify({ op: 'init' })}`)}
        />
      ) : told.repo === 'no-git' ? (
        <Quiet words="Git Is Not Installed" />
      ) : (
        <GitView
          key={`${project}:${told.at ?? ''}`}
          project={project}
          state={told}
          tells={tells}
          picture={picture}
          say={say}
          pickRepo={pick}
        />
      )
    flushSync(() => root?.render(view))
  }
  // The view reads as it comes into sight, of the repository picked in the project, if one was.
  function read() {
    paint()
    const kept = picked(project)
    say(kept === null ? 'git refresh' : `git refresh ${JSON.stringify(kept)}`)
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
      // A state of another repository than the one shown is not older: its count is its own.
      if (next && told && (next.at ?? '') === (told.at ?? '') && !newer(told, next)) return paint()
      told = next
      paint()
    },
  }
}

Object.assign(window, { mountGit })
