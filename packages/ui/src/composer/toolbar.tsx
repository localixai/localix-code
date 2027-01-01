/**
 * The composer's foot, the same for a session and a new chat, in every host and width (TERM-150,
 * owner 2026-12-17): "+" for what to add (`add-menu.tsx`), whether the chat may use the Mac's
 * apps (`wing/mac-button.tsx`), the new chat's folder (when there are
 * several), one chip for the model, its effort and the mode (`model/model-chip.tsx`; its picker holds
 * the agent's other settings and Remote Access too), or in its place, for an agent that reports no
 * model, the control for what options it has (`agent-options.tsx`), then the usage ring once half the
 * context is used (this chat pointed at, every plan pressed) and the one round button that sends, queues or stops.
 * A quiet placeholder stands in while a new chat's options load. Where the row runs out of room
 * the model's name is cut at its end; nothing else gives way. The small window over another app has
 * the same foot, with what is its own before the usage ring (`slots.tsx` `Small`).
 */
import type { HarnessView, SessionView, SettingsView } from '@localix-code/contracts'
import { memo, useCallback, useMemo } from 'react'

import { useAgents } from '../agents-context.tsx'
import { useHost } from '../host.tsx'
import { SkeletonBar } from '../controls/skeleton.tsx'
import { MachineWait } from '../home/machine-wait.tsx'
import { useSlots } from '../slots.tsx'
import { useMeant } from '../lib/meant.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { AddMenu } from './add-menu.tsx'
import { AgentOptions } from './agent-options.tsx'
import type { FolderSlot } from './folder-button.tsx'
import { FolderButton } from './folder-button.tsx'
import { ModelChip } from './model/model-chip.tsx'
import { toolbarPlan } from './picker-face.ts'
import { SendButton } from './send-button.tsx'
import { UsageRing } from './usage-ring.tsx'
import type { Dictate } from '../voice/dictation.ts'
import { useWaits } from '../voice/dictation.ts'
import { CallButton } from '../voice/call-button.tsx'
import { MacButton } from '../wing/mac-button.tsx'
import { VoiceButton } from '../voice/voice-button.tsx'
import { VoiceDone } from '../voice/voice-done.tsx'

/** What the toolbar knows of a new chat beyond its options. */
export interface DraftSlot {
  readonly loading: boolean
}

export interface ToolbarProps {
  readonly session: SessionView
  readonly harnesses: readonly HarnessView[]
  readonly settings: SettingsView
  readonly voice: Dictate
  readonly stop: boolean
  readonly ready: boolean
  /** A turn runs and there is text: the press queues it behind the turn. */
  readonly queues: boolean
  /** Bumped on each send, so the arrow plays its launch. */
  readonly sent: number
  readonly press: () => void
  readonly mention: () => void
  readonly command: () => void
  /** The model picker's open state, kept by the composer so Cmd/Ctrl+. in the field opens it. */
  readonly modelOpen: boolean
  readonly setModelOpen: (open: boolean) => void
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
  const hasItems = session.items.length > 0
  const hasCompact = hasItems && session.commands.some((command) => command.name === 'compact')
  return useMemo(() => {
    if (!hasCompact) return null
    return () =>
      host.post({
        type: 'prompt',
        session: session.id,
        key: newPromptKey(),
        parts: [{ kind: 'text', text: '/compact' }],
      })
  }, [hasCompact, host, session.id])
}

/**
 * Two at most: Speak, and after it Send with words, Stop at work; with neither a call stands before it, so that the line ends where Done comes.
 * While recording, only Done stands at the end of the line.
 * Send comes as the person writes, and is pressed at once. Stop, and Speak where a button has gone, come up under the hand that has just
 * sent or stopped, and take no second press of a double click for their own.
 */
function RoundButton(props: ToolbarProps) {
  const { session, voice, stop, queues, ready, sent, press } = props
  const { small } = useSlots()
  const last = stop ? 'stop' : ready ? 'send' : null
  const isMeant = useMeant(String(last))
  const pressed = useCallback(() => {
    if (last === 'send' || isMeant()) press()
  }, [last, isMeant, press])
  const isSpeakMeant = useCallback(() => last !== null || isMeant(), [last, isMeant])
  // One that waits is the call's, which has its own buttons over the field.
  if (voice.phase !== 'idle') return voice.waits() ? null : <VoiceDone voice={voice} sent={sent} />
  return (
    <>
      {ready || stop ? null : <CallButton session={session.id} />}
      <VoiceButton
        voice={voice}
        title={small?.speak}
        restore={props.restore}
        isMeant={isSpeakMeant}
      />
      {ready || stop ? (
        <SendButton stop={stop} queues={queues} ready={ready} sent={sent} press={pressed} />
      ) : null}
    </>
  )
}

export const Toolbar = memo(function Toolbar(props: ToolbarProps) {
  const { session, harnesses, settings, modelOpen, setModelOpen, restore, draft, folder, voice } =
    props
  const { small } = useSlots()
  const waits = useWaits(voice)
  const speaks = voice.phase !== 'idle' && !waits
  const { favourites } = useAgents()
  const plan = useMemo(
    () => toolbarPlan(session.options, { harnesses, own: session.harness }),
    [session.options, harnesses, session.harness],
  )
  const loading = draft?.loading === true && session.options.length === 0
  const compact = useCompact(session)
  const options = useMemo(
    () => (plan.mode ? [plan.mode.option, ...plan.settings] : plan.settings),
    [plan],
  )
  return (
    <div className="lx-composer-foot">
      <div className="lx-foot-tools" inert={speaks}>
        <AddMenu mention={props.mention} command={props.command} />
        <MacButton chat={session.id} isNew={small !== undefined && session.items.length === 0} />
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
              mode={plan.mode}
              options={options}
              favourites={favourites}
              recents={settings.recentModels}
              open={modelOpen}
              setOpen={setModelOpen}
              restore={restore}
            />
          ) : null}
          {!loading && plan.model === null ? (
            <AgentOptions
              session={session.id}
              mode={plan.mode}
              options={options}
              restore={restore}
            />
          ) : null}
        </div>
      </div>
      {speaks ? null : small?.tools(restore)}
      {speaks ? null : <UsageRing usage={session.usage} compact={draft ? null : compact} />}
      <RoundButton {...props} />
    </div>
  )
})
