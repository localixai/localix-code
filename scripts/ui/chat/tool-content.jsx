//! Tool output is projected as text, diffs, locations and expandable raw detail.
import React from 'react'
import { Disclosure } from '../shared/motion'
import { Icon } from './primitives'
import { textOf } from './transcript'

function Diff({ content }) {
  const old = (content.oldText || '').split('\n')
  const next = (content.newText || '').split('\n')
  let head = 0, tail = 0
  while (head < old.length && head < next.length && old[head] === next[head]) head++
  while (tail < old.length - head && tail < next.length - head &&
    old.at(-1 - tail) === next.at(-1 - tail)) tail++
  return <div className="tool-diff">
    <div className="path">{content.path}</div>
    {old.slice(head, old.length - tail).map((line, i) => <div className="del" key={`old${i}`}>− {line}</div>)}
    {next.slice(head, next.length - tail).map((line, i) => <div className="add" key={`new${i}`}>+ {line}</div>)}
  </div>
}

function ToolContent({ content }) {
  if (content.type === 'diff') return <Diff content={content} />
  if (content.type === 'terminal') {
    return <div>{content.output || content.terminal?.output ||
      (content.terminalId ? `Terminal ${content.terminalId}` : '')}</div>
  }
  return <div>{textOf(content)}</div>
}

const subjectKeys = new Set(['command', 'file_path', 'path', 'pattern', 'url', 'query'])
function inputOf(tool, subject) {
  const input = tool.rawInput
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const rest = Object.entries(input).filter(([key, value]) => !subjectKeys.has(key) || String(value) !== subject)
    return rest.length ? Object.fromEntries(rest) : undefined
  }
  return input === subject ? undefined : input
}

function Raw({ label, value }) {
  if (value == null || value === '') return null
  return <section aria-label={label} className="tool-raw">
    <b>{label}</b><pre>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
  </section>
}

export function hasToolBody(tool, subject) {
  return !!(tool.content?.length || tool.locations?.length || tool.rawOutput != null || inputOf(tool, subject) != null)
}

export function ToolBody({ tool, subject }) {
  const input = inputOf(tool, subject)
  return <div className="tool-body">
    {tool.content?.length > 0 && <div className="tool-results" role="group" aria-label="Result">
      {tool.content.map((content, i) => <ToolContent content={content} key={i} />)}
    </div>}
    {!!tool.locations?.length && <ul className="tool-locations" aria-label="Locations">
      {tool.locations.map(({ path, line }, i) => <li key={i}>{path}{line ? `:${line}` : ''}</li>)}
    </ul>}
    {!tool.content?.length && <Raw label="Result" value={tool.rawOutput} />}
    {(input != null || (!!tool.content?.length && tool.rawOutput != null)) &&
      <Disclosure className="tool-details" defer summary={<>Details <Icon name="right" className="chev" /></>}>
        <Raw label="Arguments" value={input} />
        {tool.content?.length > 0 && <Raw label="Raw Output" value={tool.rawOutput} />}
      </Disclosure>}
  </div>
}
