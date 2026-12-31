/** What of voice is on its way to the computer: each download by its name, and how far it is. */
import type { VoicePack, VoiceView } from '@localix-code/contracts'

import { ProgressBar } from '../controls/progress-bar.tsx'
import { brought, isComing, named } from './languages.ts'

function One(props: { readonly name: string; readonly of: Pick<VoicePack, 'size' | 'state'> }) {
  const { state } = props.of
  if (state.at !== 'coming') return null
  return (
    <div className="lx-voice-coming">
      <span className="lx-voice-coming-words">
        <span>{props.name}</span>
        <span className="lx-voice-bytes">{brought(props.of)}</span>
      </span>
      <ProgressBar share={state.got / state.size} label={`Downloading ${props.name}`} />
    </div>
  )
}

export const Coming = ({ view }: { readonly view: VoiceView }) => (
  <>
    {view.packs.filter(isComing).map((pack) => (
      <One key={pack.id} name={named(pack.languages)} of={pack} />
    ))}
    {view.speech === null ? null : <One name="Voice for Answers" of={view.speech} />}
  </>
)
