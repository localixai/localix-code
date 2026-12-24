/**
 * The plugin's page in Obsidian's Settings: the two things that are about this vault's plugin and
 * not the chat (`settings.ts`), and the way to the chat's own settings.
 */
import type { App, Plugin } from 'obsidian'
import { PluginSettingTab, Setting } from 'obsidian'

import type { OwnSettings } from './settings.ts'

export interface SettingsPorts {
  readonly now: () => OwnSettings
  readonly change: (changed: Partial<OwnSettings>) => Promise<void>
  /** Opens the chat on its own Settings. */
  readonly openChat: () => void
}

export class LocalixSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    plugin: Plugin,
    private readonly ports: SettingsPorts,
  ) {
    super(app, plugin)
  }

  override display(): void {
    const { containerEl, ports } = this
    containerEl.empty()
    new Setting(containerEl)
      .setName('Agents, models and chat')
      .setDesc('Shared by every Localix Code on this computer.')
      .addButton((button) =>
        button.setButtonText('Open chat settings').onClick(() => {
          ports.openChat()
        }),
      )
    new Setting(containerEl)
      .setName('Install localixd automatically')
      .setDesc(
        'The local daemon that runs your agents. Downloaded from dl.localix.ai, its signature checked, and kept current.',
      )
      .addToggle((toggle) =>
        toggle
          .setValue(ports.now().autoInstall)
          .onChange((autoInstall) => ports.change({ autoInstall })),
      )
    new Setting(containerEl)
      .setName('Path to localixd')
      .setDesc('Leave empty to find it.')
      .addText((text) =>
        text
          .setPlaceholder('~/.local/bin/localixd')
          .setValue(ports.now().daemonPath)
          .onChange((daemonPath) => ports.change({ daemonPath: daemonPath.trim() })),
      )
  }
}
