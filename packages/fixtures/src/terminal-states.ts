/**
 * The terminal shown, in each state the page draws (TERM-118 E6.4): being started, running,
 * being reached again after a drop (its last screen kept), ended and never reached; for the
 * catalogue's `?terminal=<state>` page.
 */
import type { ShownTerminal, TerminalEntry, TerminalScreen } from '@localix-code/contracts'
import { blankScreen, UNTOLD } from '@localix-code/contracts'

const ID = 'mac-1'
const COLS = 64
const ROWS = 18

/** A shell's screen after a few commands, the cursor after the prompt. */
function screen(): TerminalScreen {
  const said = [
    '~/code/shop git:(fix/login) echo handover-mark',
    'handover-mark',
    '~/code/shop git:(fix/login) git status --short',
    ' M src/login.rs',
    '~/code/shop git:(fix/login) ',
  ]
  const blank = blankScreen(COLS, ROWS)
  return {
    ...blank,
    lines: blank.lines.map((row, y) => {
      const text = said[y]
      return text === undefined ? row : [{ x: 0, text, look: null, wide: false }]
    }),
    cursor: { x: 29, y: 4, shape: 'block', blinking: true },
  }
}

const STATES: Readonly<Record<string, ShownTerminal['state']>> = {
  opening: { at: 'opening' },
  running: { at: 'running', id: ID },
  recovering: { at: 'recovering', id: ID },
  ended: { at: 'ended', id: ID, end: { code: 0, signal: null } },
  failed: { at: 'failed', why: 'This device may no longer use this terminal.' },
}

export const TERMINAL_STATE_NAMES: readonly string[] = Object.keys(STATES)

/** The terminal shown in state `name` (running when the name is not one). */
export function terminalIn(name: string): { shown: ShownTerminal; entry: TerminalEntry } {
  const state = STATES[name] ?? { at: 'running', id: ID }
  const empty = state.at === 'opening' || state.at === 'failed'
  return {
    shown: {
      state,
      screen: empty ? blankScreen(COLS, ROWS) : screen(),
      title: null,
      back: 0,
      history: 0,
      secret: false,
      mouse: false,
    },
    entry: {
      id: ID,
      cwd: '/Users/ana/code/shop',
      folder: null,
      title: null,
      program: 'zsh',
      state: null,
      end: null,
      cols: COLS,
      rows: ROWS,
      told: UNTOLD,
    },
  }
}
