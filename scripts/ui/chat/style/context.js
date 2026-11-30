//! The chat's context styles, installed with the React root: the start page, the draft's chips
//! and a message's parts, the `@` list's groups and crumbs, the paths that open, the drop's line.
export default `
/* The start page, as the window with no tab offers its first commands: the lab's mark, then 28 pt
   rows of a 16 pt glyph, the words and the keys in the quiet ink; centred in the reading column. */
.start{margin:auto;display:flex;flex-direction:column;align-items:center;gap:20px;width:min(248px,100%);user-select:none;-webkit-user-select:none}
.start-mark{display:block;width:64px;height:64px}
.start-mark svg{display:block;width:64px;height:64px;fill:initial;stroke:none}
.start-rows{display:flex;flex-direction:column;gap:2px;width:100%;margin:0;padding:0;list-style:none;transition:opacity var(--t-fade) var(--ease)}
.start-rows[data-quiet]{opacity:.5}
.start-row{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 10px;border:0;border-radius:var(--r-2);background:none;
  color:var(--ink-2);font-size:13px;line-height:16px;text-align:left;transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
.start-row:hover{background:var(--ov-2);color:var(--fg);transition:none}
.start-row:active{background:var(--ov-3);transition:none}
.start-row:focus-visible{outline-offset:-2px}
.start-row .label{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.start-row kbd{flex:none;font:inherit;color:var(--ink-3);font-variant-numeric:tabular-nums}

/* A file's picture is a drawing in its own colours, not a line glyph; kept once, out of sight. */
.file-glyph{flex:none;width:16px;height:16px;fill:initial;stroke:none}
html[data-inactive] .file-glyph{opacity:.6}
.glyph-shelf{position:absolute;width:0;height:0;overflow:hidden}

/* The draft's chips over the field, one row that scrolls sideways. A chip is 24 pt in Callout,
   a hairline round it and no fill at rest, grey pointed at; its act takes its picture's place. */
.refs{display:flex;gap:4px;min-width:0;padding:8px var(--chat-text-inset) 0;user-select:none;-webkit-user-select:none}
.refs[hidden]{display:none}
.ref{flex:none;display:inline-flex;align-items:center;max-width:240px;height:24px;padding-inline-start:2px;border-radius:var(--r-2);
  box-shadow:var(--hair-in);color:var(--fg);font-size:12px;line-height:15px;transition:background-color var(--t-out) var(--ease)}
.ref:hover{background:var(--ov-2);transition:none}
.ref-lead{flex:none;display:grid;place-items:center;width:20px;height:20px;color:var(--ink-2)}
.ref-lead>*{grid-area:1/1}
.ref-lead svg{width:14px;height:14px}
/* Out of sight but still in the Tab order: the keyboard reaching it shows it. */
.ref .ref-act{width:20px;height:20px;border-radius:var(--r-1);opacity:0}
.ref[data-act]:is(:hover,:focus-within) .ref-act{opacity:1}
.ref[data-act]:is(:hover,:focus-within) .ref-lead>:not(.ref-act){visibility:hidden}
.ref-open{display:flex;align-items:center;flex:1 1 auto;min-width:0;height:24px;padding:0 8px 0 2px;border:0;border-radius:var(--r-2);
  background:none;color:inherit;font-size:12px;line-height:15px;text-align:left}
.ref-open:focus-visible{outline-offset:-2px}
.ref-name{min-width:0;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ref-rest{flex:none;color:var(--ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.ref[data-skipped] .ref-name{color:var(--ink-2);font-weight:400}
/* A sent message's parts, under its words. */
.you .refs{padding:0;margin-top:6px}
.you .refs:first-child{margin-top:0}

/* The way back from a folder in the @ list: Back, then the crumbs, the last the folder shown. */
.crumbs{display:flex;align-items:center;gap:2px;height:28px;margin:4px 4px 0;padding-inline-end:4px;border-bottom:.5px solid var(--line)}
.crumbs .btn.ico{width:24px;height:24px}
.crumbs .btn.ico svg{width:14px;height:14px}
.crumbs ol{display:flex;align-items:center;min-width:0;margin:0;padding:0;list-style:none;overflow:hidden}
.crumbs li{display:flex;align-items:center;min-width:0}
.crumbs .sep{flex:none;width:12px;height:12px;color:var(--ink-3)}
.crumb{min-width:0;max-width:160px;height:24px;padding:0 4px;border:0;border-radius:var(--r-2);background:none;color:var(--ink-2);
  font-size:12px;line-height:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background-color var(--t-out) var(--ease)}
.crumb:hover{background:var(--ov-2);color:var(--fg);transition:none}
.crumb:active{background:var(--ov-3)}
.crumb[aria-current]{color:var(--fg);font-weight:600}
/* The @ list's groups at its top, the context and then the files, each under its name in
   Subhead and the quiet ink, as a menu's section heading. */
.inline .group{padding:6px 8px 2px;color:var(--ink-2);font-size:11px;line-height:14px;font-weight:600}
.inline .group:first-child{padding-top:2px}
/* A row's folder is cut at its start, so its last names show. */
.inline .item .about{direction:rtl;text-align:left}
.inline .item .open{width:16px;height:16px;color:var(--ink-2)}

/* A path in an answer that opens: its picture, its name and its line, as the text reads. */
.say .flowdown a.path-link,.path-link{color:var(--fg);text-decoration:none;white-space:nowrap}
.path-link>svg{display:inline-block;width:14px;height:14px;margin-inline-end:3px;vertical-align:-2px}
.path-link:hover .path-name{text-decoration:underline;text-underline-offset:2px}
.path-line{color:var(--ink-2);font-variant-numeric:tabular-nums}

/* A drag the chat takes, over it: a line round the page, over everything and moving nothing. */
.drop-line{position:fixed;inset:4px;z-index:30;border-radius:var(--r-4);box-shadow:inset 0 0 0 2px var(--focus);pointer-events:none;
  opacity:0;transition:opacity var(--t-fade) var(--ease)}
.drop-line[data-over]{opacity:1}
`
