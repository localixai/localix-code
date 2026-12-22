/**
 * The roles that make an element a control, and the selector of every element that is one by its
 * tag or its role.
 */
export const ROLES = [
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemradio',
  'menuitemcheckbox',
  'option',
  'gridcell',
  'combobox',
  'textbox',
  'searchbox',
  'spinbutton',
  'slider',
  'treeitem',
]
export const SELECTOR =
  'a[href],button,input,textarea,select,summary,[contenteditable="true"],' +
  ROLES.map((role) => `[role="${role}"]`).join(',')
