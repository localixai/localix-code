//! Changes grouped by directory, with single-child directory chains compacted.
import React, { useMemo, useState } from 'react'

export type Entry = { path: string; code: string; picture?: string }
type Folder = { name: string; key: string; folders: Map<string, Folder>; files: Entry[] }
const folder = (name: string, key: string): Folder => ({ name, key, folders: new Map(), files: [] })
const states: Record<string, string> = {
  '?': 'Untracked', M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied', U: 'Unmerged', T: 'Type changed',
}
const describe = (code: string) => [...code].map((letter) => states[letter] ?? letter).join(', ')
const basename = (path: string) => path.replace(/\/$/, '').split('/').at(-1)

function arrange(entries: Entry[]) {
  const root = folder('', '')
  for (const entry of entries) {
    let at = root
    for (const name of entry.path.replace(/\/$/, '').split('/').slice(0, -1)) {
      let next = at.folders.get(name)
      if (!next) {
        next = folder(name, `${at.key}/${name}`)
        at.folders.set(name, next)
      }
      at = next
    }
    at.files.push(entry)
  }
  return root
}

function Rows({ node, closed, toggle, openDiff, selected, picture }: {
  node: Folder; closed: Set<string>; toggle: (key: string) => void
  openDiff: (path: string) => void; selected: string | null; picture: (name: string) => string | null
}) {
  return <>
    {[...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name)).map((first) => {
      let last = first, label = first.name
      while (!last.files.length && last.folders.size === 1) {
        const child = last.folders.values().next().value
        if (!child) break
        last = child
        label += `/${last.name}`
      }
      const open = !closed.has(first.key)
      const icon = picture(open ? 'folder-open' : 'folder')
      return <li key={first.key}>
        <button type="button" className="btn plain git-folder tw:w-full tw:min-w-0" aria-expanded={open}
          title={label} onClick={() => toggle(first.key)}>
          <svg className="git-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
          {icon ? <svg className="git-picture" viewBox="0 0 16 16" aria-hidden="true"><use href={icon} /></svg>
            : <svg className="git-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h4L8 6h5.5v6.5h-11z" /></svg>}
          <span className="tw:truncate">{label}</span>
        </button>
        {open && <ul><Rows node={last} closed={closed} toggle={toggle} openDiff={openDiff} selected={selected} picture={picture} /></ul>}
      </li>
    })}
    {[...node.files].sort((a, b) => a.path.localeCompare(b.path)).map(({ path, code, picture: name }) => {
      const icon = name ? picture(name) : null
      return <li key={path}>
        <button type="button" className="btn plain git-file tw:w-full tw:min-w-0" title={`${path} — ${describe(code)}`}
          aria-label={`View diff for ${path}: ${describe(code)}`} aria-current={selected === path ? 'true' : undefined}
          onClick={() => openDiff(path)}>
          {icon ? <svg className="git-picture" viewBox="0 0 16 16" aria-hidden="true"><use href={icon} /></svg>
            : <svg className="git-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3" /></svg>}
          <span className="tw:truncate">{basename(path)}</span>
          <span className="git-code tw:ml-auto tw:shrink-0" aria-hidden="true">{code}</span>
        </button>
      </li>
    })}
  </>
}

export function ChangeTree({ entries, changed, diff, picture }: {
  entries: Entry[]; changed: number; diff: (path: string) => void; picture: (name: string) => string | null
}) {
  const [closed, setClosed] = useState(new Set<string>())
  const [selected, setSelected] = useState<string | null>(null)
  const node = useMemo(() => arrange(entries), [entries])
  function toggle(key: string) {
    setClosed((previous) => {
      const next = new Set(previous)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }
  return <ul aria-label={`${changed} changed ${changed === 1 ? 'entry' : 'entries'}`} className="git-list tw:overflow-y-auto">
    <Rows node={node} closed={closed} toggle={toggle} selected={selected} picture={picture}
      openDiff={(path) => { setSelected(path); diff(path) }} />
    {entries.length < changed && <li className="git-empty">And {changed - entries.length} more</li>}
  </ul>
}
