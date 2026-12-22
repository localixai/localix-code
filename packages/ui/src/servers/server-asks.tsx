/**
 * The two acts on a server of this phone that ask something first, each in the ui's one dialog
 * over the sheet, so the sheet under it never moves: its new name (Save), and its removal, which
 * says how much room it frees before the person confirms, since it takes the server's Ubuntu, its
 * agents and their sign-ins with it.
 */
import type { PhoneServers } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { feelTouch } from '../lib/feel.ts'
import { showToast } from '../toast/store.ts'
import { megabytes, whyOf } from './server-words.ts'

export function RenameServer(props: {
  readonly open: boolean
  readonly name: string
  readonly save: (name: string) => void
  readonly close: () => void
}) {
  return (
    <Dialog
      open={props.open}
      tone="neutral"
      icon="edit"
      title="Rename Server"
      detail="The name this phone shows for it."
      yes="Save"
      field={{ label: 'Name', value: props.name, maxLength: 60 }}
      onYes={(name) => {
        if (name) props.save(name)
        props.close()
      }}
      onClose={props.close}
    />
  )
}

export function RemoveServer(props: {
  readonly open: boolean
  readonly servers: PhoneServers
  readonly id: string
  readonly name: string
  readonly removed: () => void
  readonly close: () => void
}) {
  const { open, servers, id, name, removed, close } = props
  const [size, setSize] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) void servers.size(id).then(setSize)
  }, [open, servers, id])
  const remove = () => {
    setBusy(true)
    servers
      .remove(id)
      .then(() => {
        feelTouch('done')
        setBusy(false)
        close()
        removed()
      })
      .catch((error: unknown) => {
        setBusy(false)
        feelTouch('error')
        showToast(whyOf(error), 'error')
      })
  }
  return (
    <Dialog
      open={open}
      tone="danger"
      icon="trash"
      title={`Remove ${name}?`}
      detail={`Its Ubuntu, its agents and their sign-ins go with it${
        size === null ? '.' : `, and ${megabytes(size)} is freed.`
      }`}
      yes="Remove"
      busy={busy}
      onYes={remove}
      onClose={close}
    />
  )
}
