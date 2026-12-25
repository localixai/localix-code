/**
 * The plugin's page in Obsidian's Settings, told as definitions so Obsidian draws it and finds it
 * in its search: the way to the chat, to its own settings, and where localixd is (`settings.ts`).
 */
import type { App, Plugin, SettingDefinitionItem } from 'obsidian'
import { PluginSettingTab } from 'obsidian'

import { keyOf } from './commands.ts'
import type { OwnSettings } from './settings.ts'

export interface SettingsPorts {
  readonly now: () => OwnSettings
  readonly change: (changed: OwnSettings) => Promise<void>
  readonly openChat: () => void
  /** Opens the chat on its own Settings. */
  readonly openSettings: () => void
}

export class LocalixSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    plugin: Plugin,
    private readonly ports: SettingsPorts,
  ) {
    super(app, plugin)
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: 'Open chat',
        desc: `In the right sidebar. Also ${keyOf('open')}, or its icon at the top of a note.`,
        action: () => this.ports.openChat(),
      },
      {
        name: 'Agents, models and chat',
        desc: 'Opens the chat’s own settings, shared by every Localix Code on this computer.',
        action: () => this.ports.openSettings(),
      },
      {
        name: 'Path to localixd',
        desc: 'The local daemon that runs your agents. Leave empty to find it.',
        control: { type: 'text', key: 'daemonPath', placeholder: '~/.local/bin/localixd' },
      },
    ]
  }

  /** The one value there is, `daemonPath`. */
  override getControlValue(): string {
    return this.ports.now().daemonPath
  }

  override setControlValue(_key: string, value: unknown): Promise<void> {
    return this.ports.change({ daemonPath: String(value).trim() })
  }
}
