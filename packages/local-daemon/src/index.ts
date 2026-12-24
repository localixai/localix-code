/**
 * localixd on this computer, for a host that runs with Node beside it (the editor's extension, a
 * notes app's plugin): found, installed from its signed release, kept current, and started over
 * its stdio. What it says and asks goes through the host's own surfaces (`ports.ts`), so nothing
 * here knows an editor.
 */
export type { DaemonCenter, Memory, Net, Report } from './ports.ts'
export { DaemonProcess } from './daemon-process.ts'
export type { Found } from './find-binary.ts'
export { locateDaemon } from './locate.ts'
export { childEnv } from './shell-path.ts'
export type { ToolCommand } from './tool-command.ts'
export { DaemonInstaller } from './install/installer.ts'
export { DaemonUpdates } from './install/daemon-updates.ts'
export { ProtocolGuard } from './install/protocol-guard.ts'
export { wasUpdated } from './install/update-policy.ts'
