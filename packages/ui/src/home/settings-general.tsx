/**
 * Settings' General section (TERM-121): how chats behave. What localixd keeps for every client of
 * the machine in use (Enter sends, thoughts, what is open as context, a finished command's notice,
 * the starred models, how a commit message is written) and, where the host serves its window to
 * its chats' agents, whether they may work it and, only while they may, the person's own Chrome
 * too (both this device's).
 */
import type { ViewState } from '@localix-code/contracts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'

import { Button } from '../controls/button.tsx'
import { goThroughAgain } from '../first-run/again.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { setPreference, usePreferences } from '../lib/preferences.ts'
import { useSlots } from '../slots.tsx'
import { useVoice } from '../voice/voice-context.tsx'
import { ChatSettings, CommitRules } from './chat-settings.tsx'
import { SwitchRow } from './daemon-rows.tsx'
import { BrowserAlertsSetting, FinishedCommands, NotificationsSetting } from './settings-look.tsx'
import { StarredModels } from './starred-models.tsx'

/** The first run once more; none where the page shows none (a phone's window). */
function FirstStepsSection() {
  const { here } = useSlots()
  const phone = usePhoneWindow()
  const voice = useVoice()
  if (here === undefined && (phone || voice === null)) return null
  return (
    <SettingsSection title="Introduction">
      <SettingsRow
        label="First steps"
        hint="What was asked as Localix Code first opened: this computer from your phone, speaking, and who answers."
        inline
      >
        <Button onClick={() => goThroughAgain()}>Show Again</Button>
      </SettingsRow>
    </SettingsSection>
  )
}

export function GeneralSection({ state }: { readonly state: ViewState }) {
  const prefs = usePreferences()
  const { agentWindow } = useSlots()
  return (
    <>
      <ChatSettings state={state} />
      <SettingsSection title="Notifications">
        <NotificationsSetting value={state.settings.notifications} />
        <BrowserAlertsSetting mode={state.settings.notifications} />
        <FinishedCommands value={state.settings.commandNotice} />
      </SettingsSection>
      {agentWindow === true ? (
        <SettingsSection title="Work">
          <SwitchRow
            name="Agent access"
            detail="Agents may open terminals, files and web pages beside the chat."
            on={prefs.agentAccess}
            toggle={() => setPreference('agentAccess', !prefs.agentAccess)}
          />
          {prefs.agentAccess ? (
            <SwitchRow
              name="Chrome for agents"
              detail="Agents may also work tabs of their own in your Chrome."
              on={prefs.agentChrome}
              toggle={() => setPreference('agentChrome', !prefs.agentChrome)}
            />
          ) : null}
        </SettingsSection>
      ) : null}
      <StarredModels state={state} />
      <CommitRules text={state.settings.commitInstructions} />
      <FirstStepsSection />
    </>
  )
}
