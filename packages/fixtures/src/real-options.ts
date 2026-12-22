/**
 * The option sets real harnesses send, for the dev page's sessions and its new chat: the model
 * select (a session's own harness's group; the new chat's, every harness's), the mode, and each
 * harness's own settings: Claude Code's effort, Fast mode, Ultracode and agent; Codex's
 * reasoning effort, fast mode and collaboration mode; OpenCode's agent; Antigravity's none.
 */
import type { OptionView } from '@localix-code/contracts'

import { GROUPS, harnessOf } from './models.ts'

interface Head {
  readonly id: string
  readonly name: string
  readonly category: string | null
}

type Choice = readonly [string, string, string?]

const select = (head: Head, value: string, values: readonly Choice[]): OptionView => ({
  kind: 'select',
  ...head,
  value,
  choices: {
    groups: [
      {
        id: null,
        name: null,
        values: values.map(([v, n, about]) => ({
          value: v,
          name: n,
          description: about ?? null,
          provider: null,
        })),
      },
    ],
  },
})

const toggle = (id: string, name: string, value: boolean): OptionView => ({
  kind: 'boolean',
  id,
  name,
  category: null,
  value,
})

const MODE = { id: 'mode', name: 'Mode', category: 'mode' }

const OWN: Readonly<Record<string, readonly OptionView[]>> = {
  claude: [
    select(MODE, 'default', [
      ['default', 'Ask first', 'Asks before each edit and command'],
      ['acceptEdits', 'Accept edits', 'Edits files on its own, asks before commands'],
      ['plan', 'Plan', 'Reads and proposes a plan, changes nothing'],
      ['auto', 'Auto', 'Decides alone, stops for anything risky'],
      ['bypassPermissions', 'Full access', 'Never asks: edits and runs anything'],
    ]),
    select({ id: 'effort', name: 'Effort', category: 'thought_level' }, 'high', [
      ['default', 'Default'],
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Xhigh'],
      ['max', 'Max'],
    ]),
    toggle('fast', 'Fast mode', true),
    toggle('ultracode', 'Ultracode', false),
    select({ id: 'agent', name: 'Agent', category: null }, 'default', [
      ['default', 'Default', 'The standard agent'],
      // An agent's own description is written for a model and runs long.
      [
        'check-runner',
        'check-runner',
        "Runs one repository's checks (tests, types, lint, format) and returns only what failed and why. Use after a change, to keep long test, compiler and linter output out of the main conversation. Give it the repository and either the exact command or the files that changed. It does not fix code.",
      ],
      [
        'test-analyzer',
        'test-analyzer',
        'Use this agent when you need to review a pull request for test coverage quality and completeness. It should be invoked after a pull request is created or updated to ensure tests adequately cover new functionality and edge cases.',
      ],
      ['reviewer', 'Reviewer', 'Reads a diff against the written rules and cites each it breaks'],
    ]),
  ],
  codex: [
    select(MODE, 'auto', [
      ['read-only', 'Read only', 'Reads and answers; asks before any change'],
      ['auto', 'Auto', 'Edits and runs in the workspace, asks to go outside it'],
      ['full-access', 'Full access', 'Edits and runs anything, network included'],
    ]),
    select({ id: 'reasoning_effort', name: 'Reasoning', category: null }, 'medium', [
      ['minimal', 'Minimal'],
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'XHigh'],
    ]),
    toggle('fast-mode', 'Fast mode', false),
    select({ id: 'collaboration_mode', name: 'Collaboration mode', category: null }, 'solo', [
      ['solo', 'Solo'],
      ['pair', 'Pair'],
      ['review', 'Review'],
    ]),
  ],
  opencode: [
    select(MODE, 'build', [
      ['build', 'Build', 'Edits and runs with the tools it is allowed'],
      ['plan', 'Plan', 'Reads and plans, changes nothing'],
    ]),
    select({ id: 'agent', name: 'Agent', category: null }, 'general', [
      ['general', 'General'],
      ['explore', 'Explore'],
    ]),
  ],
  'antigravity-acp': [],
}

/** The model select at `model`: every harness's group, or only its own harness's. */
function modelSelect(model: string, every: boolean): OptionView {
  const own = harnessOf(model)
  const groups = every ? GROUPS : GROUPS.filter((group) => group.id === own)
  return {
    kind: 'select',
    id: 'model',
    name: 'Model',
    category: 'model',
    value: model,
    choices: { groups },
  }
}

/** The options of a chat on `model`: the mode first, the model, then its harness's settings. */
export function optionsFor(model: string, every: boolean): readonly OptionView[] {
  const [mode, ...rest] = OWN[harnessOf(model) ?? ''] ?? []
  return [...(mode ? [mode] : []), modelSelect(model, every), ...rest]
}

/** A Claude Code session's options. */
export const OPTIONS = optionsFor('claude/sonnet', false)

/** The new chat's options: the model select spans every harness. */
export const DRAFT_OPTIONS = optionsFor('claude/sonnet', true)
