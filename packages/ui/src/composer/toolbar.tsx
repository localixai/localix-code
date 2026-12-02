/**
 * The composer's foot, the same for a session and a new chat: "+" (`add-menu.tsx`), the new
 * chat's folder (when there are several), the mode (`mode-chip.tsx`), the model with everything
 * else it is set with (`model/model-chip.tsx`), a tag for each boolean that is on (a press opens
 * the model's picker, where it is switched), the plan's usage at the row's right end
 * (`plan-chip.tsx`), then the context ring and the one round button that sends, queues or stops.
 * A quiet placeholder stands in while a new chat's options load. The row folds to the room it has
 * (`toolbar-fit.ts`): the plan's usage goes first, then the tags, then the mode shows its glyph
 * alone, then the model drops its effort, and past that its name is cut.
 */
import type { HarnessView, PlanUsage, SessionView, SettingsView } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

import { useHost } from '../host.tsx'
import { chipText } from '../lib/usage.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { AddMenu } from './add-menu.tsx'
import type { FolderSlot } from './folder-button.tsx'
import { FolderButton } from './folder-button.tsx'
import { ModeChip } from './mode-chip.tsx'
import { ModelChip } from './model/model-chip.tsx'
import { PlanChip } from './plan-chip.tsx'
import type { ToolbarPlan } from './picker-face.ts'
import { toolbarPlan } from './picker-face.ts'
import { RowMeasure } from './row-measure.tsx'
import type { Form, RowItems } from './toolbar-fit.ts'
import { foldSteps } from './toolbar-fit.ts'
import { SendButton } from './send-button.tsx'
import type { SendButtonProps } from './send-button.tsx'
import { UsageRing } from './usage-ring.tsx'
import { useToolbarFit } from './use-toolbar-fit.ts'

/** What the toolbar knows of a new chat beyond its options. */
export interface DraftSlot {
  readonly loading: boolean
}

/** The model picker's open state, kept by the composer so Cmd/Ctrl+. in the field opens it. */
interface ModelSlot {
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
}

export interface ToolbarProps {
  readonly session: SessionView
  readonly harnesses: readonly HarnessView[]
  readonly settings: SettingsView
  readonly limits: readonly PlanUsage[]
  readonly send: SendButtonProps
  readonly mention: () => void
  readonly command: () => void
  readonly model: ModelSlot
  /** Gives the focus back to the composer's field when a picker closes. */
  readonly restore: () => void
  /** A new chat: its options may still be loading. */
  readonly draft?: DraftSlot | undefined
  /** The new chat's folder, when the workspace has several. */
  readonly folder?: FolderSlot | undefined
}

/** What the row's forms depend on: when it changes, the row is measured again. */
const signatureOf = (plan: ToolbarPlan, limits: readonly PlanUsage[]): string =>
  [
    limits[0] ? `usage|${chipText(limits[0])}` : '',
    plan.mode ? `mode|${plan.mode.name}` : '',
    plan.model ? `model|${plan.model.short}|${plan.model.effort ?? ''}|${plan.model.tab?.id}` : '',
    ...plan.tags.map((tag) => `tag|${tag.label}`),
  ].join('\n')

function Tags({
  plan,
  forms,
  open,
}: {
  plan: ToolbarPlan
  forms: (n: number) => Form
  open: () => void
}) {
  const first = Number(plan.mode !== null) + Number(plan.model !== null)
  return plan.tags.map((tag, n) =>
    forms(first + n) === 'hidden' ? null : (
      <button
        key={tag.option.id}
        type="button"
        className="lx-option-tag"
        title={`${tag.option.name} is on: change it in the model's settings`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={open}
      >
        {tag.label}
      </button>
    ),
  )
}

/** Sends `/compact` as a prompt, when the agent offers that command and there is a chat to compact. */
function useCompact(session: SessionView): (() => void) | null {
  const host = useHost()
  if (session.items.length === 0) return null
  if (!session.commands.some((command) => command.name === 'compact')) return null
  return () => {
    const key = promptKey(crypto.randomUUID())
    if (key)
      host.post({
        type: 'prompt',
        session: session.id,
        key,
        parts: [{ kind: 'text', text: '/compact' }],
      })
  }
}

/** What the option row holds, for its fold order. */
const itemsOf = (plan: ToolbarPlan, limits: readonly PlanUsage[]): RowItems => ({
  mode: plan.mode !== null,
  model: plan.model !== null,
  tags: plan.tags.length,
  plan: limits.length > 0,
})

/** The session's harness's mark and name, for the plan chip. */
function markOf(session: SessionView, harnesses: readonly HarnessView[]) {
  const harness = session.harness
  const icon = harnesses.find((each) => each.id === harness?.id)?.icon ?? null
  return { icon, name: harness?.name ?? '' }
}

export function Toolbar(props: ToolbarProps) {
  const { session, harnesses, settings, limits, send, model, restore, draft, folder } = props
  const plan = toolbarPlan(session.options, { harnesses, own: session.harness })
  const loading = draft?.loading === true && session.options.length === 0
  const items = itemsOf(plan, limits)
  const steps = foldSteps(items)
  const compact = useCompact(session)
  const mark = markOf(session, harnesses)
  const planAt = Number(items.mode) + Number(items.model) + items.tags
  const fit = useToolbarFit(signatureOf(plan, limits), steps)
  const form = (index: number): Form => fit.forms[index] ?? 'full'
  const modelAt = Number(items.mode)
  return (
    <div className="lx-composer-foot">
      <AddMenu mention={props.mention} command={props.command} />
      {folder ? <FolderButton name={folder.name} choose={folder.choose} /> : null}
      <div ref={fit.room} className="lx-pickers">
        {loading ? (
          <span className="lx-foot-chip lx-foot-placeholder" role="status">
            <ShimmerText>Loading models</ShimmerText>
          </span>
        ) : null}
        {plan.mode ? (
          <ModeChip session={session.id} face={plan.mode} form={form(0)} restore={restore} />
        ) : null}
        {plan.model ? (
          <ModelChip
            session={session.id}
            face={plan.model}
            settings={plan.settings}
            favourites={settings.favoriteModels}
            recents={settings.recentModels}
            form={form(modelAt)}
            open={model.open}
            setOpen={model.setOpen}
            restore={restore}
          />
        ) : null}
        <Tags plan={plan} forms={form} open={() => model.setOpen(true)} />
        {limits.length > 0 ? (
          <span className="lx-plan-slot">
            <PlanChip limits={limits} {...mark} form={form(planAt)} />
          </span>
        ) : null}
      </div>
      <UsageRing usage={session.usage} limits={limits} compact={draft ? null : compact} />
      <SendButton {...send} />
      <RowMeasure ref={fit.measure} plan={plan} usage={{ limits, ...mark }} />
    </div>
  )
}
