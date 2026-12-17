/**
 * The composer's foot, the same for a session and a new chat, in every host and width (TERM-150,
 * owner 2026-12-17): "+" for what to add (`add-menu.tsx`), the new chat's folder (when there are
 * several), the model (`model/model-chip.tsx`), one control for how the agent works (the mode,
 * the agent's settings and Remote Access in one menu, `agent-options.tsx`), then the usage ring
 * (this chat pointed at, every plan pressed) and the one round button that sends, queues or stops.
 * A quiet placeholder stands in while a new chat's options load. Where the row runs out of room
 * the model's name is cut at its end; nothing else gives way.
 */
import type { HarnessView, SessionView, SettingsView } from '@localix-code/contracts'

import { useAgents } from '../agents-context.tsx'
import { useHost } from '../host.tsx'
import { SkeletonBar } from '../controls/skeleton.tsx'
import { MachineWait } from '../home/machine-wait.tsx'
import { newPromptKey } from '../lib/prompt-key.ts'
import { AddMenu } from './add-menu.tsx'
import { AgentOptions } from './agent-options.tsx'
import type { FolderSlot } from './folder-button.tsx'
import { FolderButton } from './folder-button.tsx'
import { ModelChip } from './model/model-chip.tsx'
import { toolbarPlan } from './picker-face.ts'
import { SendButton } from './send-button.tsx'
import type { SendButtonProps } from './send-button.tsx'
import { UsageRing } from './usage-ring.tsx'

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

export function Toolbar(props: ToolbarProps) {
  const { session, harnesses, settings, send, model, restore, draft, folder } = props
  const { favourites } = useAgents()
  const plan = toolbarPlan(session.options, { harnesses, own: session.harness })
  const loading = draft?.loading === true && session.options.length === 0
  const compact = useCompact(session)
  const options = plan.mode ? [plan.mode.option, ...plan.settings] : plan.settings
  return (
    <div className="lx-composer-foot">
      <AddMenu mention={props.mention} command={props.command} />
      {folder ? <FolderButton name={folder.name} choose={folder.choose} /> : null}
      <div className="lx-pickers">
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
        {plan.model ? (
          <ModelChip
            session={session.id}
            face={plan.model}
            favourites={favourites}
            recents={settings.recentModels}
            open={model.open}
            setOpen={model.setOpen}
            restore={restore}
          />
        ) : null}
        {loading ? null : (
          <AgentOptions session={session.id} mode={plan.mode} options={options} restore={restore} />
        )}
      </div>
      <UsageRing usage={session.usage} compact={draft ? null : compact} />
      <SendButton {...send} />
    </div>
  )
}
