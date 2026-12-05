/**
 * The words the parts taken from Localix Remote say (`apps/web/src/shared/i18n`), in English, as
 * Remote has them: they ask for them by key, so the parts stay as they are in Remote.
 */
import { createInstance } from 'i18next'
import { initReactI18next } from 'react-i18next'

const en = {
  common: { cancel: 'Cancel', close: 'Close' },
  profile: { open: 'Open profile' },
  files: {
    loading: 'Reading the folder',
    emptyFolder: 'Empty',
    unreadable: 'Could not read this folder',
    truncated: 'More entries are not shown',
    changedInside: 'Holds changes',
  },
  git: {
    states: {
      unmodified: 'Unchanged',
      modified: 'Modified',
      added: 'Added',
      deleted: 'Deleted',
      renamed: 'Renamed',
      copied: 'Copied',
      'type-changed': 'Type changed',
      untracked: 'Untracked',
      ignored: 'Ignored',
      conflicted: 'Conflict',
    },
  },
}

const i18n = createInstance()
void i18n.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
})
