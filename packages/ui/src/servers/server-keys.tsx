/**
 * The keys a person may give the agents of a server on this phone instead of signing in (an API
 * key, a long-lived token), as a page the server's sheet opens over itself, or a sheet of their own
 * from Settings: each a field with Save, or Clear for one given. The app's shell keeps them outside the server's files and outside the page's storage
 * (0600); the page never reads one back, only which are given. Signing in itself is the ui's one
 * sign-in (the model picker, the agents panel).
 */
import type { PhoneCatalog, PhoneServers } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Drawer } from '../controls/drawer.tsx'
import { Group } from '../home/daemon-rows.tsx'
import { feelTouch } from '../lib/feel.ts'

function KeyField(props: {
  readonly label: string
  readonly given: boolean
  readonly save: (value: string) => Promise<void>
}) {
  const { label, given, save } = props
  const [value, setValue] = useState('')
  const empty = value.trim() === ''
  return (
    <label className="lx-setting lx-server-key">
      <span className="lx-setting-name">{label}</span>
      <span className="lx-server-key-field">
        <input
          className="lx-input"
          type="password"
          aria-label={label}
          placeholder={given ? 'Saved' : 'Not set'}
          value={value}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button
          disabled={empty && !given}
          onClick={() => void save(value).then(() => setValue(''))}
        >
          {empty && given ? 'Clear' : 'Save'}
        </Button>
      </span>
    </label>
  )
}

/** The keys of server `id`: what the sheet of its own holds, and the page a server's sheet opens
 *  over itself (`server-sheet.tsx`). */
export function ServerKeysPage(props: { readonly servers: PhoneServers; readonly id: string }) {
  const { servers, id } = props
  const [catalog, setCatalog] = useState<PhoneCatalog | null>(null)
  const [given, setGiven] = useState<readonly string[]>([])
  useEffect(() => {
    void servers.catalog().then(setCatalog)
    void servers.keys(id).then(setGiven)
  }, [servers, id])
  const save = async (name: string, value: string) => {
    try {
      await servers.setKey(id, name, value)
      feelTouch('success')
      setGiven(await servers.keys(id))
    } catch {
      feelTouch('error')
    }
  }
  return (
    <div className="lx-server-sheet lx-dpanel">
      <Group note="A key reaches this server's agents only. The server starts again to take it.">
        {(catalog?.keys ?? []).map((key) => (
          <KeyField
            key={key.name}
            label={key.label}
            given={given.includes(key.name)}
            save={(value) => save(key.name, value)}
          />
        ))}
      </Group>
    </div>
  )
}

/** The keys in a sheet of their own, named in its head with Close (Settings' page of a server). */
export function ServerKeys(props: {
  readonly servers: PhoneServers
  readonly id: string | null
  readonly close: () => void
}) {
  const { servers, id, close } = props
  return (
    <Drawer open={id !== null} close={close} title="Keys" head={{}} fit>
      {id === null ? null : <ServerKeysPage servers={servers} id={id} />}
    </Drawer>
  )
}
