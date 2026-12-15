/**
 * Settings' General section (TERM-121): how chats behave. What localixd keeps for every client of
 * the machine in use (Enter sends, thoughts, what is open as context, a finished command's notice,
 * the starred models, how a commit message is written) and, where the host serves its window to
 * its chats' agents, whether they may work it (this device's).
 */
import type { ViewState } from '@localix-code/contracts'
import { SettingsSection } from '@localix-code/ui-kit'

import { setPreference, usePreferences } from '../lib/preferences.ts'
import { useSlots } from '../slots.tsx'
import { ChatSettings, CommitRules } from './chat-settings.tsx'
import { SwitchRow } from './daemon-rows.tsx'
import { FinishedCommands } from './settings-look.tsx'
import { StarredModels } from './starred-models.tsx'

export function GeneralSection({ state }: { readonly state: ViewState }) {
  const prefs = usePreferences()
  const { agentWindow } = useSlots()
  return (
    <>
      <ChatSettings state={state} />
      <SettingsSection title="Work">
        <FinishedCommands value={state.settings.commandNotice} />
        {agentWindow === true ? (
          <SwitchRow
            name="Agent access"
            detail="The agent in a chat works the window: opens terminals and files beside the chat. Off, no agent reaches the window."
            on={prefs.agentAccess}
            toggle={() => setPreference('agentAccess', !prefs.agentAccess)}
          />
        ) : null}
      </SettingsSection>
      <StarredModels state={state} />
      <CommitRules text={state.settings.commitInstructions} />
    </>
  )
}
