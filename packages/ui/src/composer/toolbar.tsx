/**
 * The composer's foot, the same for a session and a new chat: "+" (`add-menu.tsx`), the new
 * chat's folder (when there are several), the mode (`mode-chip.tsx`), the model with everything
 * else it is set with (`model/model-chip.tsx`), a tag for each boolean that is on (a press opens
 * the model's picker, where it is switched), then the usage ring (this chat pointed at, every
 * plan pressed) and the one round button that sends, queues or stops. A quiet placeholder stands
 * in while a new chat's options load. The row folds to the room it has (`toolbar-fit.ts`): the
 * tags go first, then the mode shows its glyph alone, then the model drops its effort, and past
 * that its name is cut.
 */
import type { HarnessView, SessionView, SettingsView } from '@localix-code/contracts'

import { useAgents } from '../agents-context.tsx'
import { useHost } from '../host.tsx'
import { SkeletonBar } from '../controls/skeleton.tsx'
import { AddMenu } from './add-menu.tsx'
import type { FolderSlot } from './folder-button.tsx'
import { FolderButton } from './folder-button.tsx'
import { useState } from 'react'

import { ModeChip } from './mode-chip.tsx'
import { ModelChip } from './model/model-chip.tsx'
import { SettingsChip } from './model/settings-chip.tsx'
import type { ToolbarPlan } from './picker-face.ts'
import { toolbarPlan } from './picker-face.ts'
import { RowMeasure } from './row-measure.tsx'
import type { Form, RowItems } from './toolbar-fit.ts'
import { foldSteps } from './toolbar-fit.ts'
import { SendButton } from './send-button.tsx'
import type { SendButtonProps } from './send-button.tsx'
import { UsageRing } from './usage-ring.tsx'
import { useToolbarFit } from './use-toolbar-fit.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { MachineWait } from '../home/machine-wait.tsx'
import { RemoteSwitch } from './remote-switch.tsx'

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
const signatureOf = (plan: ToolbarPlan): string =>
  [
    plan.mode ? `mode|${plan.mode.name}` : '',
    plan.model ? `model|${plan.model.short}|${plan.model.effort ?? ''}|${plan.model.tab?.id}` : '',
    plan.settings.length > 0 ? 'settings' : '',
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
  const first =
    Number(plan.mode !== null) + Number(plan.model !== null) + Number(plan.settings.length > 0)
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
    const key = newPromptKey()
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
const itemsOf = (plan: ToolbarPlan): RowItems => ({
  mode: plan.mode !== null,
  model: plan.model !== null,
  settings: plan.settings.length > 0,
  tags: plan.tags.length,
})

export function Toolbar(props: ToolbarProps) {
  const { session, harnesses, settings, send, model, restore, draft, folder } = props
  const { favourites } = useAgents()
  const plan = toolbarPlan(session.options, { harnesses, own: session.harness })
  const loading = draft?.loading === true && session.options.length === 0
  const items = itemsOf(plan)
  const steps = foldSteps(items)
  const compact = useCompact(session)
  const fit = useToolbarFit(signatureOf(plan), steps)
  const form = (index: number): Form => fit.forms[index] ?? 'full'
  const modelAt = Number(items.mode)
  const [tuning, setTuning] = useState(false)
  // A phone's mode is its glyph alone, its name in the sheet it opens: the row's room is the
  // model's, as the phone's app had it.
  const phone = usePhoneWindow()
  return (
    <div className="lx-composer-foot">
      <AddMenu mention={props.mention} command={props.command} />
      {folder ? <FolderButton name={folder.name} choose={folder.choose} /> : null}
      <div ref={fit.room} className="lx-pickers">
        {loading ? (
          // The pickers' place while the models are read: a chip's skeleton, named for
          // assistive tools, so the chips take its place with nothing moving.
          <span
            className="lx-foot-chip lx-foot-placeholder"
            role="status"
            aria-label="Loading models"
          >
            <MachineWait say="nothing">
              <SkeletonBar width="5.5rem" height={10} />
            </MachineWait>
          </span>
        ) : null}
        {plan.mode ? (
          <ModeChip
            session={session.id}
            face={plan.mode}
            form={phone ? 'icon' : form(0)}
            restore={restore}
          />
        ) : null}
        {plan.model ? (
          <ModelChip
            session={session.id}
            face={plan.model}
            favourites={favourites}
            recents={settings.recentModels}
            form={form(modelAt)}
            open={model.open}
            setOpen={model.setOpen}
            restore={restore}
          />
        ) : null}
        {items.settings ? (
          <SettingsChip
            session={session.id}
            settings={plan.settings}
            open={tuning}
            setOpen={setTuning}
            restore={restore}
          />
        ) : null}
        <Tags plan={plan} forms={form} open={() => setTuning(true)} />
      </div>
      <RemoteSwitch />
      <UsageRing usage={session.usage} compact={draft ? null : compact} />
      <SendButton {...send} />
      <RowMeasure ref={fit.measure} plan={plan} />
    </div>
  )
}
