/**
 * The languages a person speaks, chosen from every one there is: those chosen and the device's own first, then all by their names,
 * found by a name in English or in the language itself. The order stands while they choose, so no row moves under a finger.
 */
import { useMemo, useState } from 'react'

import { SearchField } from '../controls/fields.tsx'
import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import { matchesQuery } from '../lib/paths.ts'
import { StepWords } from '../welcome/steps-frame.tsx'
import { everyLanguage, offered, ownName } from './languages.ts'
import type { VoiceSetup } from './voice-setup.ts'

export function LanguagesStep({ setup }: { readonly setup: VoiceSetup }) {
  const { view, chosen, toggle } = setup
  const [query, setQuery] = useState('')
  const [first] = useState(() => [...chosen, ...navigator.languages])
  const rows = useMemo(() => {
    const all = everyLanguage(view)
    const lead = new Set(offered(view, first).map(({ code }) => code))
    const known = all.filter(({ code }) => lead.has(code) || first.includes(code))
    return [...known, ...all.filter((language) => !known.includes(language))].map((language) => ({
      ...language,
      own: ownName(language),
    }))
  }, [view, first])
  const shown = rows.filter(({ code, name, own }) => matchesQuery(query, name, own ?? '', code))
  return (
    <>
      <StepWords
        title="Choose Your Languages"
        lead="Those you speak. You can change them any time in Settings."
      />
      <div className="lx-languages">
        <SearchField query={query} set={setQuery} label="Find a language" />
        <div className="lx-languages-list" role="group" aria-label="Languages You Speak">
          {shown.map(({ code, name, own }) => (
            <button
              key={code}
              type="button"
              role="checkbox"
              aria-checked={chosen.includes(code)}
              className="lx-setting"
              onClick={() => {
                feelTouch('toggle')
                toggle(code)
              }}
            >
              <span className="lx-setting-name">{name}</span>
              {own === null ? null : (
                <span className="lx-setting-value" lang={code}>
                  {own}
                </span>
              )}
              <span className="lx-voice-chosen">
                {chosen.includes(code) ? <Icon name="check" /> : null}
              </span>
            </button>
          ))}
          {shown.length === 0 ? <p className="lx-quiet">No Matching Languages</p> : null}
        </div>
      </div>
    </>
  )
}
