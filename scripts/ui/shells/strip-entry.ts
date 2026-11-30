//! The React controls mounted inside the strip's native WebView adapter.
import './git-status'
import { mountSidebarViews } from './sidebar-views'
import { mountSearch } from './search/mount'

Object.assign(window, { mountSidebarViews, mountSearch })
