/**
 * What a call was asked, where nothing else on it says so: its fields by name, a value as words
 * (a list by commas, the rest as it is written), never the harness's JSON. A command, a file read
 * and an edit say their own, and a program that works in the person's apps is read as code; an input
 * that was cut no longer reads as fields, and shows as it came.
 */
import type { ToolItem } from '@localix-code/contracts'

import { codeText } from '../../lib/code-text.ts'
import { relativeTo } from '../../lib/paths.ts'
import { inputCommand, inputFields, namesFile, toolFilePath } from '../../lib/tool-input.ts'
import { searchedFor } from '../../lib/tool-words.ts'
import { appProgram } from '../../lib/window-face.ts'
import { LinkedText } from '../links/path-link.tsx'
import { useSessionScope } from '../session-context.tsx'
import { Clip, ClipPart } from './clip.tsx'
import { CodeView } from './code-view.tsx'

/** Whether the call's own body or line already says what it was asked. */
function saidElsewhere(tool: ToolItem): boolean {
  if (tool.body.some((body) => 'files' in body || ('command' in body && body.command))) return true
  return tool.tool === 'read' && toolFilePath(tool) !== null
}

function valueWords(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.every((one) => typeof one !== 'object')) return value.join(', ')
  return JSON.stringify(value, null, 1)
}

/** The fields worth a line: all of a server's tool's; of a search's only the words (where it
 *  looked, in which files), since what it looked for is its line's and the rest are its switches. */
function shownFields(tool: ToolItem, cwd: string | null): readonly (readonly [string, string])[] {
  const sought = searchedFor(tool)
  return inputFields(tool.input).fields.flatMap(([name, value]) => {
    if (sought !== null && (typeof value !== 'string' || value === sought || SWITCHES.test(name)))
      return []
    const words = valueWords(value)
    if (words === '') return []
    return [[name, namesFile(name) ? relativeTo(words, cwd) : words] as const]
  })
}

/** The fields a search says how to answer by, which say nothing of what was looked for. */
const SWITCHES = /mode|format/i

export function CallFields({ tool }: { readonly tool: ToolItem }) {
  const { cwd } = useSessionScope()
  if (!tool.input || saidElsewhere(tool)) return null
  if (!inputFields(tool.input).whole) {
    return (
      <Clip id={`${tool.id}:input`}>
        <ClipPart name="input" lines={4}>
          <pre className="lx-call-output">{inputCommand(tool.input) ?? tool.input}</pre>
        </ClipPart>
      </Clip>
    )
  }
  const program = appProgram(tool.title, tool.input)
  if (program !== null)
    return <CodeView code={codeText(program, 'javascript', null)} id={`${tool.id}:program`} />
  const shown = shownFields(tool, cwd)
  if (shown.length === 0) return null
  return (
    <Clip id={`${tool.id}:input`}>
      <ClipPart name="input" lines={8}>
        <dl className="lx-call-fields" aria-label="Input">
          {shown.map(([name, words]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <LinkedText text={words} />
              </dd>
            </div>
          ))}
        </dl>
      </ClipPart>
    </Clip>
  )
}
