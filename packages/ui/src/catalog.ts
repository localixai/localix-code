/**
 * What the catalogue (`apps/catalog`, `@localix-code/ui/catalog`) draws beyond the ui's own
 * exports: the primitives every screen is built from, each the very one the product uses, so the
 * catalogue shows them exactly as every product does. Nothing but the catalogue takes this entry.
 */
export { SettingsItemRow, SettingsNotice, SettingsRow, SettingsSection } from '@localix-code/ui-kit'
export { Key, LinkButton } from './controls/button.tsx'
export { CodeCells, CodeShown } from './controls/code-cells.tsx'
export { Fold } from './controls/fold.tsx'
export { FirstInstall } from './first-run/first-install.tsx'
export { DeviceAccess } from './machines/device-access.tsx'
export { OwnAccount } from './machines/own-account.tsx'
export type { DeviceAct } from './machines/device-roles.ts'
export type { DeviceRow } from '@localix-code/contracts'
export { HoldButton } from './controls/hold-button.tsx'
export { OptionList } from './controls/option-list.tsx'
export type { ListEntry } from './controls/option-list.tsx'
export { PlanGroup } from './home/plan-rows.tsx'
export { ProgressBar } from './controls/progress-bar.tsx'
export { SkeletonBar, SkeletonRows } from './controls/skeleton.tsx'
export { SwitchMark } from './controls/switch.tsx'
export { FactRow, SwitchRow } from './home/daemon-rows.tsx'
export { ICON_NAMES } from './lib/icon-names.ts'
export { LinkMenu } from './page/link-leave.tsx'
export { ShellOff } from './workspace/shell-off.tsx'
export { SlotsProvider } from './slots.tsx'
export { PRODUCTS } from './welcome/products.ts'
export { WebDoc } from './web/web-doc.tsx'
export { PickField, SearchField, Stepper } from './controls/fields.tsx'
