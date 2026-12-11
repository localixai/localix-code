//! The strip WebView's stable mounts for the window, the sidebar, the view under the strip and the
//! status bar.
import React from 'react'

export function Strip() {
  return (
    <>
      <div id="head" className="tw:relative">
        <div id="bar">
          <div id="lead">
            <nav id="cr" aria-label="Project and work session"></nav>
          </div>
          <div id="sx"></div>
          <div id="end">
            <div className="grp">
              <button
                type="button"
                className="btn plain ico b"
                id="nt"
                title="Create"
                aria-label="Create"
                aria-haspopup="menu"
              ></button>
              <span className="b" id="ev" title="Show events">
                <svg viewBox="0 0 16 16">
                  <path d="M3 11c1-.9 1.5-2 1.5-4.3a3.5 3.5 0 0 1 7 0c0 2.3.5 3.4 1.5 4.3zM6.7 13.2a1.4 1.4 0 0 0 2.6 0" />
                </svg>
                <span className="d" hidden></span>
                <span className="wk" hidden></span>
              </span>
              <button
                type="button"
                className="btn plain ico b"
                id="mo"
                aria-label="More Window Actions"
                title="More Window Actions"
                aria-haspopup="menu"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" />
                </svg>
              </button>
            </div>
          </div>
        </div>
        <template id="find-row" />
        <div id="blank"></div>
        <div id="tabs"></div>
        <div id="menu"></div>
      </div>
      <div id="back"></div>
      <div id="side">
        <div id="sh" className="pane-seam">
          <div id="side-views" className="tw:min-w-0" />
          <span className="b" id="sc" title="Hide the sidebar">
            <svg viewBox="0 0 16 16">
              <path d="M4.5 3h7a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-7a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2zM6.5 3v10" />
            </svg>
          </span>
        </div>
        <div id="session-view" className="side-body" role="tabpanel" aria-labelledby="ss">
          <div className="side-band">
            <label id="sk">
              <span id="si"></span>
              <input
                id="sq"
                spellCheck={false}
                autoComplete="off"
                aria-label="Search sessions"
                placeholder="Search sessions"
              />
            </label>
            <button
              type="button"
              className="btn plain ico b"
              id="sn"
              aria-label="New Work Session"
              title="New Work Session"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 3.5v9M3.5 8h9" />
              </svg>
            </button>
          </div>
          <div id="sl" role="listbox" aria-label="Work Sessions" tabIndex={0}></div>
        </div>
        <div id="files-view" className="side-body" role="tabpanel" aria-labelledby="sf">
          <div id="fh" className="side-band">
            <span id="fhn"></span>
            <button
              type="button"
              className="btn plain ico b"
              id="fhm"
              aria-label="Folder Actions"
              title="Folder actions"
              aria-haspopup="menu"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" />
              </svg>
            </button>
          </div>
          <div id="ft" role="tree" aria-label="Files" tabIndex={0}>
            <div id="fr"></div>
          </div>
        </div>
        <div id="git-view" className="side-body" role="tabpanel" aria-labelledby="sv-git" />
        <div id="acct" hidden>
          <button type="button" id="acb"></button>
        </div>
      </div>
      <div id="status" role="toolbar" aria-label="Status">
        <div id="str">
          <div className="st-side">
            <button
              type="button"
              className="btn plain ico b"
              id="cf"
              aria-label="Buy Us a Coffee"
              title="Buy Us a Coffee"
            ></button>
            <button
              type="button"
              className="btn plain ico b"
              id="sg"
              aria-label="Settings"
              title="Settings"
            ></button>
            <button type="button" className="st" id="stb" hidden></button>
            <button type="button" className="st" id="stc" hidden></button>
          </div>
          <div className="st-side">
            <div className="st-side" id="sp"></div>
            <button type="button" className="st" id="stw" hidden></button>
            <button
              type="button"
              className="st"
              id="stt"
              aria-label="Show Terminal"
              title="Show Terminal"
            ></button>
          </div>
        </div>
      </div>
      <svg id="fp" aria-hidden="true"></svg>
      <div
        id="grip"
        role="separator"
        aria-orientation="vertical"
        aria-label="Sidebar width"
        tabIndex={0}
        title="Drag or use arrow keys to resize; Home resets"
      ></div>
      <div id="gh"></div>
      <div
        id="line"
        role="separator"
        aria-orientation="vertical"
        aria-label="Split width"
        tabIndex={0}
        title="Drag or use arrow keys to resize; Home evens the panes"
      ></div>
    </>
  )
}
