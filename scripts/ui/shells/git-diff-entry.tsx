//! A numbered comparison that switches to inline rows in a narrow document pane.
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { changedText, patch, type Line, type Row } from './diff-lines'

type Data = { path?: string; error?: string; sections?: [string, string][] }

function Code({ line, other, sign, showNumber = true }: {
  line?: Line; other?: Line; sign?: '+' | '−'; showNumber?: boolean
}) {
  if (!line) return <span className="diff-cell absent" aria-hidden="true" />
  const [prefix, edit, suffix] = changedText(line.text, other?.text)
  return <span className={`diff-cell${sign === '+' ? ' added' : sign ? ' removed' : ''}`}>
    <span className="diff-number">{showNumber && line.number}</span>
    <span className="diff-sign" aria-hidden="true">{sign}</span>
    <code>{prefix}{sign && other && edit ? <mark>{edit}</mark> : edit}{suffix || (!line.text ? ' ' : '')}</code>
  </span>
}

function DiffRow({ row, wide }: { row: Row; wide: boolean }) {
  if (!row.changed) {
    return wide ? <div className="diff-pair"><Code line={row.before} /><Code line={row.after} /></div>
      : <div className="diff-context"><span className="diff-number">{row.before?.number}</span><Code line={row.after} /></div>
  }
  if (wide) return <div className="diff-pair">
    <Code line={row.before} other={row.after} sign="−" /><Code line={row.after} other={row.before} sign="+" />
  </div>
  return <>
    {row.before && <div className="diff-context deletion"><span className="diff-number">{row.before.number}</span>
      <Code line={row.before} other={row.after} sign="−" showNumber={false} /></div>}
    {row.after && <div className="diff-context insertion"><span className="diff-number" aria-hidden="true" />
      <Code line={row.after} other={row.before} sign="+" /></div>}
  </>
}

function Diff({ data }: { data: Data | null }) {
  const [wide, setWide] = useState(() => matchMedia('(min-width: 840px)').matches)
  useEffect(() => {
    const width = matchMedia('(min-width: 840px)')
    const changed = () => setWide(width.matches)
    width.addEventListener('change', changed)
    return () => width.removeEventListener('change', changed)
  }, [])
  const file = data?.path?.split('/').at(-1)
  const sections = React.useMemo(() => (data?.sections ?? []).map(([label, text]) => ({ label, ...patch(text) })), [data])
  const count = sections.reduce((total, section) => total + section.hunks.length, 0)
  const [position, setPosition] = useState(-1)
  function jump(direction: number) {
    const next = position < 0 ? (direction > 0 ? 0 : count - 1) : (position + direction + count) % count
    document.getElementById(`diff-hunk-${next}`)?.scrollIntoView({ block: 'start' })
    setPosition(next)
  }
  let hunkIndex = 0
  return <>
    <header className="diff-head"><strong>{file || 'Git Diff'}</strong>
      {file && file !== data?.path && <span title={data?.path}>{data?.path}</span>}
      {count > 1 && <div className="diff-nav">
        <button className="btn plain ico" type="button" aria-label="Previous change" title="Previous change" onClick={() => jump(-1)}>↑</button>
        <button className="btn plain ico" type="button" aria-label="Next change" title="Next change" onClick={() => jump(1)}>↓</button>
      </div>}
    </header>
    <main className={`diff-body${wide ? ' wide' : ''}`} aria-label="File comparison">
      {sections.length ? sections.map(({ label, hunks, binary, noNewline }) =>
        <section className="diff-section" aria-label={label} key={label}>
          <h2>{label}{wide && !!hunks.length && <span>Before <span>After</span></span>}</h2>
          {hunks.map((hunk) => {
            const index = hunkIndex++
            return <div className="diff-hunk" id={`diff-hunk-${index}`} key={index}>
              <div className="diff-location">Lines {hunk.before} → {hunk.after}{hunk.label && ` · ${hunk.label}`}</div>
              {hunk.rows.map((row, line) => <DiffRow row={row} wide={wide} key={line} />)}
            </div>
          })}
          {!hunks.length && <p className="diff-empty">{binary ? 'Binary file changed.' : 'No changed text lines.'}</p>}
          {noNewline && <p className="diff-empty">No newline at the end of the file.</p>}
        </section>) : <p className="diff-empty">{data?.error ??
          (data?.path ? 'No text changes for this file.' : 'Pick a changed file in the Git sidebar.')}</p>}
    </main>
  </>
}

const root = document.getElementById('git-diff')
if (root) {
  const data: Data | null = JSON.parse(root.dataset.model ?? 'null')
  createRoot(root).render(<Diff data={data} />)
}
