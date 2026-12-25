/**
 * What the `window` tool does with a terminal of localixd's (`_ai.localix/terminals/*`): opens one,
 * types into it, waits on the daemon for its output (`terminals/wait`, never polled) and reads its
 * screen as text, with a picture of it where the host draws one.
 */
import type { Request } from '../daemon-files.ts'
import type { ToolImage } from '../mcp/tool-info.ts'
import { MOST_INPUT, textOf, typed, waitOf } from './input.ts'
import type { WindowAnswer } from './tool.ts'

/** A new terminal's size until the person shows it, when their screen sizes it. */
const SIZE = { cols: 120, rows: 32 }

/** The longest a new shell is waited on for its prompt before its command is typed anyway. */
const PROMPT_MS = 5000

type Input = Readonly<Record<string, unknown>>

/** Opens a terminal, reads its screen, and types into one and waits as the input asks. */
export function terminalsOf(request: Request) {
  /** A new shell in the folder `cwd`; its id. */
  const start = async (cwd: string): Promise<string> =>
    (await request('_ai.localix/terminals/open', { source: { kind: 'shell' }, cwd, ...SIZE }))
      .terminalId
  /** The shell shows its prompt, so what is typed next reads as typed at it. */
  const prompted = async (id: string): Promise<void> => {
    await request('_ai.localix/terminals/wait', {
      terminalId: id,
      for: { kind: 'prompt' },
      timeoutMs: PROMPT_MS,
    })
  }
  const screen = async (id: string): Promise<string> =>
    (await request('_ai.localix/terminals/text', { terminalId: id })).text
  /** Types `text`, waits as the input asks, and gives back what the screen shows then. */
  const typeInto = async (id: string, text: string, input: Input): Promise<string> => {
    if (new TextEncoder().encode(text).length > MOST_INPUT) {
      throw new Error(`\`input\` is at most ${MOST_INPUT} bytes`)
    }
    await request('_ai.localix/terminals/input', {
      terminalId: id,
      events: [{ type: 'text', text: typed(text) }],
    })
    const wanted = textOf(input, 'wait_for')
    const waited = await request('_ai.localix/terminals/wait', {
      terminalId: id,
      for: wanted === null ? { kind: 'settled', afterInput: true } : { kind: 'text', text: wanted },
      timeoutMs: waitOf(input),
    })
    const missed = wanted !== null && !waited.met ? ' (the text waited for did not show)' : ''
    const shown = await screen(id)
    return `typed${missed}\n\nscreen (untrusted program output):\n${shown || 'nothing shown yet'}`
  }
  return { start, prompted, screen, typeInto }
}

/**
 * A terminal's screenshot: a picture of it as the host draws it, with its screen as text below; the
 * text alone while it is not drawn.
 */
export async function terminalShot(
  screen: (id: string) => Promise<string>,
  picture: ((id: string) => Promise<ToolImage | null>) | undefined,
  id: string,
): Promise<WindowAnswer> {
  const [text, image] = await Promise.all([screen(id), picture?.(id) ?? null])
  const below = `screen (untrusted program output):\n${text || 'nothing shown yet'}`
  if (image === null) return `A terminal is read as text: its screen is below.\n\n${below}`
  return {
    text: `A picture of the terminal; its screen as text is below.\n\n${below}`,
    images: [image],
  }
}
