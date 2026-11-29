/**
 * Updates that change a session's meta rather than its transcript: the plan, the commands and
 * options the agent offers, the title, context usage, suggested prompts; and a notice, which is
 * an item. Each maps ACP's open sets onto the view model's closed ones.
 */
import type { HarnessRef, NoticeLevel, PlanEntryView, PlanStatus } from '@localix-acp/contracts'
import { harnessId, NOTICE_LEVELS, PLAN_STATUSES } from '@localix-acp/contracts'

import { markdownOfAll } from './content.ts'
import { notice } from './errors.ts'
import type { Folds } from './fold-types.ts'
import { commandsOf, optionsOf } from './options.ts'
import type { Tx } from './tx.ts'
import { liveOf, meta, setLive } from './tx.ts'
import { usageOf } from './usage.ts'
import type { Obj } from './wire.ts'
import { child, list, meta as metaKey, num, obj, str, within } from './wire.ts'

/** `ai.localix/harness` of a session answer or list entry. */
export function harnessOf(from: Obj | null): HarnessRef | null {
  const harness = obj(metaKey(from, 'ai.localix/harness'))
  const id = harnessId(str(harness, 'id') ?? '')
  return id ? { id, name: str(harness, 'name') ?? id } : null
}

const PRIORITIES = ['high', 'medium', 'low'] as const

/** ACP's plan status beyond the view's three: a cancelled step is no longer to be done. */
const PLAN_EXTRA: Readonly<Record<string, PlanStatus>> = { cancelled: 'completed' }

function entryOf(entry: Obj): PlanEntryView {
  const raw = str(entry, 'status')
  return {
    text: str(entry, 'content') ?? '',
    status: PLAN_EXTRA[raw ?? ''] ?? within(PLAN_STATUSES, raw, 'pending'),
    priority: within(PRIORITIES, str(entry, 'priority'), 'medium'),
  }
}

const PLANS: Readonly<Record<string, (plan: Obj) => PlanEntryView[]>> = {
  items: (plan) => list(plan, 'entries').map(entryOf),
  markdown: (plan) => [
    { text: str(plan, 'content') ?? '', status: 'in_progress', priority: 'medium' },
  ],
}

function promptText(suggestion: Obj): string {
  const prompt = suggestion['prompt']
  return Array.isArray(prompt) ? markdownOfAll(prompt) : ''
}

function setPlan(tx: Tx, session: Parameters<typeof meta>[1], plan: Obj | null): void {
  const type = str(plan, 'type') ?? ''
  const make = plan && Object.hasOwn(PLANS, type) ? PLANS[type] : undefined
  if (!plan || !make) return
  setLive(tx, session, () => ({ planId: str(plan, 'planId') }))
  meta(tx, session, { plan: make(plan) })
}

export const FOLD_META: Folds<
  | 'plan_update'
  | 'plan_removed'
  | 'available_commands_update'
  | 'config_option_update'
  | 'session_info_update'
  | 'usage_update'
  | 'notice'
  | 'prompt_suggestions_update'
> = {
  plan_update: (tx, ctx, update) => setPlan(tx, ctx.session, child(update, 'plan')),
  plan_removed: (tx, ctx, update) => {
    const planId = liveOf(tx, ctx.session)?.planId ?? null
    const removed = str(update, 'planId')
    if (planId !== null && removed !== null && removed !== planId) return
    setLive(tx, ctx.session, () => ({ planId: null }))
    meta(tx, ctx.session, { plan: [] })
  },
  available_commands_update: (tx, ctx, update) =>
    meta(tx, ctx.session, { commands: commandsOf(list(update, 'availableCommands')) }),
  config_option_update: (tx, ctx, update) =>
    meta(tx, ctx.session, { options: optionsOf(list(update, 'configOptions')) }),
  session_info_update: (tx, ctx, update) => {
    const title = str(update, 'title')
    if (title !== null) meta(tx, ctx.session, { title })
  },
  usage_update: (tx, ctx, update) => {
    const cost = child(update, 'cost')
    const amount = num(cost, 'amount')
    const currency = str(cost, 'currency')
    meta(tx, ctx.session, {
      usage: {
        ...usageOf(tx, ctx.session),
        contextUsed: num(update, 'used'),
        contextSize: num(update, 'size'),
        cost: amount === null || currency === null ? null : { amount, currency },
      },
    })
  },
  notice: (tx, ctx, update) => {
    const level: NoticeLevel = within(NOTICE_LEVELS, str(update, 'severity'), 'info')
    const description = str(update, 'description')
    const title = str(update, 'title') ?? ''
    notice(tx, ctx.session, level, description ? `${title}\n${description}` : title)
  },
  prompt_suggestions_update: (tx, ctx, update) =>
    meta(tx, ctx.session, {
      suggestions: list(update, 'suggestions')
        .map(promptText)
        .filter((text) => text.length > 0),
    }),
}
