/**
 * What can be done with an opened call, as glyphs at the end of its line: open the file it read,
 * open its change as a diff or undo it, copy what it printed, and stop it while it works. A call
 * that changed several files keeps each file's actions in that file's own line.
 */
import type { ToolItem } from '@localix-code/contracts'

import { useCan } from '../../abilities.tsx'
import { IconButton } from '../../controls/button.tsx'
import { parseAnsi } from '../../lib/ansi.ts'
import { atWork } from '../../lib/tool-face.ts'
import { toolFilePath, toolPlaces } from '../../lib/tool-input.ts'
import { CopyGlyph } from '../items/copy-text.tsx'
import { useSessionScope } from '../session-context.tsx'
import { ChangeActions } from './change-parts.tsx'

/** What the call printed, its colours dropped; null when it printed nothing. */
export function printed(tool: ToolItem): string | null {
  const shown = tool.body.flatMap((body) => ('output' in body && body.output ? [body.output] : []))
  const output = shown.length > 0 ? shown.join('\n') : tool.body.length === 0 ? tool.output : null
  return output
    ? parseAnsi(output)
        .map((run) => run.text)
        .join('')
    : null
}

/** The one file a call changed; null when it changed none or several. */
function onlyChange(tool: ToolItem) {
  const files = tool.body.flatMap((body) => ('files' in body ? body.files : []))
  return files.length === 1 ? (files[0] ?? null) : null
}

export function ToolActs({ tool }: { readonly tool: ToolItem }) {
  const scope = useSessionScope()
  const diffs = useCan('diff.open')
  const working = atWork(tool)
  const change = onlyChange(tool)
  const place =
    tool.tool === 'read' && toolFilePath(tool) !== null ? toolPlaces(tool)[0] : undefined
  const output = printed(tool)
  const of = { session: scope.id, tools: [tool.id], path: change?.path ?? '' }
  return (
    <>
      {place ? (
        <IconButton
          icon="open"
          label="Open file"
          size="sm"
          onClick={(event) =>
            scope.post({
              type: 'file.open',
              path: place.path,
              lines: place.line ? { start: place.line, end: place.line } : null,
              side: event.metaKey || event.ctrlKey,
            })
          }
        />
      ) : null}
      {change ? (
        <ChangeActions
          open={diffs ? () => scope.post({ type: 'diff.open', ...of }) : null}
          undo={working ? null : () => scope.post({ type: 'change.undo', ...of })}
          undone={tool.undone?.includes(change.path) ?? false}
        />
      ) : null}
      {output === null ? null : <CopyGlyph label="Copy output" text={() => output} />}
      {tool.cancellable && working ? (
        <IconButton
          icon="stop"
          label="Stop"
          size="sm"
          onClick={() => scope.post({ type: 'tool.cancel', session: scope.id, tool: tool.id })}
        />
      ) : null}
    </>
  )
}
