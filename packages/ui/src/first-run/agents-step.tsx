/** The agents on the computer, among the first steps as they are gone through again: who does the work, and where to add one. */
import { harnessRuns } from '@localix-code/contracts'
import { SettingsRow } from '@localix-code/ui-kit'

import { useAgents } from '../agents-context.tsx'
import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { askSettings } from '../workspace/settings-at.ts'
import { StepWords } from '../welcome/steps-frame.tsx'

/** `leave`: the steps end where an agent is added. */
export function AgentsStep({ leave }: { readonly leave: () => void }) {
  const { harnesses } = useAgents()
  const add = (): void => {
    leave()
    askSettings('agents')
  }
  return (
    <>
      <StepWords title="Your Agents" lead="They do the work. You can have several." />
      <div className="lx-voice-welcome">
        <div className="lx-steps-rows">
          {harnesses.map((harness) => (
            <SettingsRow
              key={harness.id}
              label={
                <span className="lx-steps-agent">
                  <HarnessIcon svg={harness.icon ?? null} name={harness.name} size={20} />
                  {harness.name}
                </span>
              }
              inline
            >
              <span className="lx-voice-bytes">
                {harnessRuns(harness) ? 'On Your Computer' : 'Not Installed'}
              </span>
            </SettingsRow>
          ))}
        </div>
        <Button onClick={add}>Add an Agent…</Button>
      </div>
    </>
  )
}
