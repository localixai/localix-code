/**
 * The new chat's commands: the daemon's, else those of a chat open with the same agent, the same
 * folder first; none for no agent or no such chat.
 */
import { describe, expect, test } from 'bun:test'

import type { CommandView, DraftView, SessionView, ViewState } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import { draftCommands } from '../src/lib/draft-commands.ts'

const command = (name: string): CommandView => ({ name, description: '', hint: null, skill: false })

function must<T>(value: T | null): T {
  if (value === null) throw new Error('bad id')
  return value
}

const CLAUDE = must(harnessId('claude-acp'))
const CODEX = must(harnessId('codex-acp'))

function open(id: string, harness: typeof CLAUDE, cwd: string, names: readonly string[]) {
  return {
    id: must(sessionId(id)),
    cwd,
    harness: { id: harness, name: harness },
    commands: names.map(command),
  } as Pick<SessionView, 'id' | 'cwd' | 'harness' | 'commands'> as SessionView
}

function state(draft: readonly string[], sessions: readonly SessionView[]) {
  const value: DraftView = {
    harness: CLAUDE,
    options: [],
    commands: draft.map(command),
    loading: false,
  }
  const opened = Object.fromEntries(sessions.map((session) => [session.id, session]))
  return { draft: value, open: opened } as Pick<ViewState, 'draft' | 'open'>
}

const names = (list: readonly CommandView[]) => list.map((entry) => entry.name)

describe('the new chat’s commands', () => {
  test('the daemon’s, when it said them', () => {
    const s = state(['review'], [open('a', CLAUDE, '/w', ['compact'])])
    expect(names(draftCommands(s, CLAUDE, '/w'))).toEqual(['review'])
  })

  test('else a chat of the same agent, in the same folder first', () => {
    const s = state(
      [],
      [open('a', CLAUDE, '/other', ['init']), open('b', CLAUDE, '/w', ['compact'])],
    )
    expect(names(draftCommands(s, CLAUDE, '/w'))).toEqual(['compact'])
    expect(names(draftCommands(s, CLAUDE, '/new'))).toEqual(['init'])
  })

  test('none from another agent, nor with no agent picked', () => {
    const s = state([], [open('a', CODEX, '/w', ['compact'])])
    expect(draftCommands(s, CLAUDE, '/w')).toEqual([])
    expect(draftCommands(s, null, '/w')).toEqual([])
  })
})
