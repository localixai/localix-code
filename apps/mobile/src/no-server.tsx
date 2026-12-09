/**
 * What a new chat shows on a phone with no server yet (the person skipped the first screen): the
 * first screen's own question and its two places, so a tap goes straight to setting one up.
 */
import { choosePlace } from './setup-later.ts'
import type { Place } from './setup-later.ts'
import { WhereChoice } from './where-choice.tsx'

function open(place: Place): void {
  choosePlace(localStorage, place)
  location.reload()
}

export function NoServer() {
  return (
    <div className="phone-no-server">
      <p className="phone-lead">Where should your agents run?</p>
      <WhereChoice phone={() => open('phone')} computer={() => open('form')} />
    </div>
  )
}
