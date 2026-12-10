/**
 * One device of the Localix Account, as a page inside the localixd panel: what it is, and the
 * two acts on it, Rename and Remove, each asked in the ui's one dialog. Removing another device
 * cuts it off at once; this machine is left by signing out, so it has no Remove.
 */
import type { AccountDeviceView } from '@localix-code/contracts'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { useHost } from '../host.tsx'
import { FactRow, Group, Page, Row } from './daemon-rows.tsx'

/** How a platform localixd names reads to a person; one it does not know, as it came. */
const PLATFORMS: Readonly<Record<string, string>> = {
  macos: 'macOS',
  linux: 'Linux',
  windows: 'Windows',
  ios: 'iPhone',
  android: 'Android',
  browser: 'Browser',
}

export function platformSaid(platform: string): string {
  return PLATFORMS[platform] ?? platform
}

type Asked = 'none' | 'rename' | 'remove'

export function DevicePage(props: {
  readonly device: AccountDeviceView
  readonly back: () => void
}) {
  const host = useHost()
  const { device } = props
  const [asked, ask] = useState<Asked>('none')
  const close = () => ask('none')
  return (
    <Page title={device.name} back={props.back}>
      <Group>
        <FactRow name="Platform" value={platformSaid(device.platform) || 'Unknown'} />
        {device.here ? <FactRow name="This machine" value="Yes" /> : null}
      </Group>
      <Group>
        <Row name="Rename" open={() => ask('rename')} />
      </Group>
      {device.here ? null : (
        <div className="lx-dpage-acts">
          <Button look="danger" onClick={() => ask('remove')}>
            Remove Device
          </Button>
        </div>
      )}
      <Dialog
        open={asked === 'rename'}
        tone="neutral"
        icon="edit"
        title="Rename Device"
        detail="Every device of the account shows the new name."
        yes="Rename"
        field={{ label: 'Name', value: device.name, maxLength: 64 }}
        onYes={(name) => {
          close()
          if (name && name !== device.name)
            host.post({ type: 'device.rename', device: device.id, name })
        }}
        onClose={close}
      />
      <Dialog
        open={asked === 'remove'}
        tone="danger"
        icon="trash"
        title={`Remove ${device.name}?`}
        detail="It loses access to your machines at once. To come back, it asks to join again."
        yes="Remove"
        onYes={() => {
          close()
          props.back()
          host.post({ type: 'device.remove', device: device.id })
        }}
        onClose={close}
      />
    </Page>
  )
}
