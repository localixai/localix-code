//! The settings form and shortcut recorder mounts.
import React from 'react'

export function Settings() {
  return <>
<main>
  <h1>Settings</h1>
  <p className="lead">How the window looks, the keys that work it, and its updates. Changes apply at once.</p>

  <div id="preferences" />

  <h2>Keyboard Shortcuts</h2>
  <label id="find"><svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg><input id="q" placeholder={"Search by name or keys, such as \"cmd d\""} spellCheck={false} autoComplete="off" /></label>
  <div id="keys" className="card tw:min-w-0"></div>
  <div className="foot" id="foot"></div>
</main>
<div id="err" role="status"></div>
  </>
}
