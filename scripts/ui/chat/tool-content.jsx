//! What a call holds, under its row, in sections as the app's tools read everywhere: In, what it
//! was given (a command, a file at its line, what else it was asked), and Out, what came back (a
//! command's output, a file's code, a patch, words, pictures) or Error when it failed. Every call
//! that holds anything opens; a file opens at its line.
import React, { createContext, useContext, useState } from 'react'
import { Markdown } from '@localix-ai/flowdown/react'
import { highlight } from '@localix-ai/flowdown/highlight'
import { FileLink, Paths } from './path-link'
import { CodeView, Console, DiffView, exitWords, useTerminal } from './code-view'
import { codeOf, patchFiles } from './tool-text'
import { textOf } from './transcript'

/** The terminals the chat's commands ran in (`terminals.ts`), for a command's output. */
export const Terminals = createContext(undefined)

/** The picture a block holds, as the update gave it (base64 data), or none. */
export function pictureOf(content) {
  const block = content?.type === 'content' ? content.content : content
  if (block?.type !== 'image' || typeof block.data !== 'string' || !block.data) return null
  const type = /^image\/[\w.+-]+$/.test(block.mimeType || '') ? block.mimeType : 'image/png'
  return { src: `data:${type};base64,${block.data}`, uri: block.uri || null }
}

/** A tool's picture: a thumbnail that opens its file when the tool named one, and otherwise
 *  grows to the column's width and back in place. */
function Picture({ picture, file }) {
  const paths = useContext(Paths)
  const [big, setBig] = useState(false)
  const path = file || (picture.uri?.startsWith('file://') ? decodeURI(picture.uri.slice(7)) : null)
  return <button type="button" className="tool-picture" data-big={big ? '' : undefined}
    title={path ? `Open ${path.split('/').at(-1)}` : big ? 'Smaller' : 'Larger'}
    aria-label={path ? `Open ${path.split('/').at(-1)}` : big ? 'Show smaller' : 'Show larger'}
    onClick={() => (path ? paths?.reveal(path) : setBig((was) => !was))}>
    <img src={picture.src} alt="" draggable={false} />
  </button>
}

const input = (tool) => tool.rawInput || {}
/** The file a tool worked on, when it named one. */
const fileOf = (tool) => tool.locations?.[0]?.path || input(tool).file_path || input(tool).path || null
/** The command a call ran, when it ran one. */
const commandOf = (tool) => typeof input(tool).command === 'string' && input(tool).command.trim() ? input(tool).command : null
/** The terminal a call's content names; a command the agent ran without naming one is looked
 *  for under the call's own id, as the agents that run in a terminal of their own name it. */
const named = (tool) => tool.content?.find((content) => content.type === 'terminal')?.terminalId || null
export const terminalOf = (tool) => named(tool) || (commandOf(tool) ? tool.id : null)
const results = (tool) => (tool.content || []).filter((content) => content.type !== 'terminal')
const plainOf = (value) => value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2)

/** Text a call gave back: a patch, a file's code, Markdown when it reads as words. */
function TextResult({ text, tool }) {
  const files = patchFiles(text)
  if (files) {
    // One file's patch under the step that names it needs no head of its own.
    const one = files.length === 1 && (!files[0].path || files[0].path === fileOf(tool))
    return files.map((file, at) => <DiffView key={at} path={file.path || fileOf(tool)} patch={file.text} head={!one} />)
  }
  const code = codeOf(text, { path: fileOf(tool), read: tool.kind === 'read' })
  if (code) return <CodeView code={code} path={fileOf(tool)} />
  return <div className="tool-text"><Markdown html={false} highlight={highlight}>{text}</Markdown></div>
}

function Result({ content, tool }) {
  const picture = pictureOf(content)
  if (picture) return <Picture picture={picture} file={fileOf(tool)} />
  if (content.type === 'diff') {
    return <DiffView path={content.path} before={content.oldText} after={content.newText} head={content.path !== fileOf(tool)} />
  }
  const text = textOf(content)
  return text.trim() ? <TextResult text={text} tool={tool} /> : null
}

/** What a call was asked beyond its command and its file. */
function asked(tool) {
  const rest = { ...input(tool) }
  for (const key of ['file_path', 'path', 'command', 'description']) delete rest[key]
  return Object.keys(rest).length ? rest : null
}

/** Whether a call holds anything to open: a command, what it gave back, the places it named, or
 *  what it was asked beyond its row's words. */
export function hasToolBody(tool) {
  return !!(commandOf(tool) || named(tool) || results(tool).length || tool.locations?.length ||
    (tool.rawOutput != null && tool.rawOutput !== '') || asked(tool))
}

/** One section of a step's body: its word (In, Out, Error) in a column of its own, what it holds
 *  beside it. A screen reader hears the section by its word once. */
function Section({ label, children }) {
  return <div className="io" role="group" aria-label={label}>
    <span className="io-label" aria-hidden="true">{label}</span>
    <div className="io-body">{children}</div>
  </div>
}

/** What a call was given: its command, else its file and what else it was asked. A change's
 *  own words (the old and the new text) are its Out, not repeated here. */
function Given({ tool }) {
  const command = commandOf(tool)
  if (command) return <pre className="io-text io-command">{command}</pre>
  const file = fileOf(tool)
  const line = tool.locations?.[0]?.line
  const rest = tool.kind === 'edit' || tool.kind === 'delete' || tool.kind === 'move' ? null : asked(tool)
  return <>
    {file && <FileLink path={file} code bare lines={line ? { start: line, end: line } : null} />}
    {rest && <pre className="io-text">{plainOf(rest)}</pre>}
  </>
}

/** The body of a step, as Studio's tools read: In (what it was given), then Out (what came
 *  back: a command's output, a file's code, a patch, words, pictures) or Error when it failed. */
export function ToolBody({ tool }) {
  const terminals = useContext(Terminals)
  const id = terminalOf(tool)
  const terminal = useTerminal(terminals, id)
  const shown = results(tool)
  const printed = terminal?.output || (!shown.length ? plainOf(tool.rawOutput) : '')
  const failed = tool.status === 'failed' && !exitWords(terminal?.exit)
  const places = !shown.length && !printed && !commandOf(tool) ? (tool.locations || []).slice(1) : []
  const given = commandOf(tool) || fileOf(tool) || asked(tool)
  const settled = ['completed', 'failed', 'cancelled'].includes(tool.status)
  const nothing = settled && !shown.length && !printed && !places.length
  return <div className="tool-body">
    {given && <Section label="In"><Given tool={tool} /></Section>}
    {(printed || shown.length > 0 || places.length > 0 || (nothing && id)) && <Section label={failed ? 'Error' : 'Out'}>
      {printed && <Console text={printed} live={!!terminal && !terminal.exit} />}
      {shown.map((content, at) => <Result content={content} tool={tool} key={at} />)}
      {places.length > 0 && <ul className="tool-locations" aria-label="Places">
        {places.map(({ path, line }, at) => <li key={at}>{path ? <FileLink path={path} code bare
          lines={line ? { start: line, end: line } : null} /> : null}</li>)}
      </ul>}
      {nothing && id && <span className="io-none">No output</span>}
    </Section>}
  </div>
}
