//! The Store's search and view mounts.
import React from 'react'

export function Store() {
  return <>
<div id="page">
  <div className="bar">
    <button className="btn plain ico" id="shut" disabled aria-label="Back" title="Back"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 3.5 5.3 8l4.5 4.5" /></svg></button>
    <label className="find field"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7.2 3a4.2 4.2 0 1 0 0 8.4a4.2 4.2 0 1 0 0 -8.4zM10.3 10.3l3 3" /></svg><input id="q" type="search" aria-label="Search the Store" placeholder="Search plugins, skills and servers" autoComplete="off" spellCheck={false} /><span id="prog" role="progressbar" aria-label="Reading the sources" aria-valuemin={0} aria-valuemax={100}><svg viewBox="0 0 16 16" aria-hidden="true"><circle className="t" cx="8" cy="8" r="5.5" /><circle className="v" cx="8" cy="8" r="5.5" pathLength="100" strokeDasharray="0 100" /></svg></span></label>
    <nav id="lib" aria-label="Your Library" className="tw:min-w-0"></nav>
  </div>
  <div className="tabs" id="tabs"><div className="row" id="kinds" role="tablist" aria-label="Store Sections"></div></div>
  <div id="said" role="status" hidden></div>
  <div id="list" tabIndex={0} aria-label="Listings"></div>
  <section id="one" hidden aria-label="Listing">
    <div className="body" id="one-body"></div>
  </section>
</div>
  </>
}
