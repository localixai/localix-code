//! Tool summary rows and their one timeline. The row itself is the disclosure row of
//! conversation.js; here are what sits in it and what a step opens to.
export default `
/* A subagent's launch is a row of its own: its state, its name, what it was asked in the quiet
   mono, Background as a word, its steps, and a chevron that opens its work in place of the chat. */
.sub-row{cursor:default}
.sub-row .what{flex:none;color:var(--fg)}
.sub-row .sub-open{flex:none;width:14px;height:14px;margin-inline-start:4px;color:var(--ink-2)}
.sub-row .time+.sub-open,.sub-row .sub-tag+.sub-open{margin-inline-start:4px}
.sub-row .about+.sub-open{margin-inline-start:auto}
.sub-tag{flex:none;padding:0 5px;border-radius:var(--r-1);box-shadow:var(--hair-in);color:var(--ink-2);font-size:11px;line-height:16px}
.sub-row .sub-tag{margin-inline-start:auto}
.sub-row .sub-tag+.time{margin-inline-start:6px}
.sub-row:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.tool .what{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:500;white-space:nowrap}
.tool .what:has(+.about),.tool .what:has(+.path-chip){max-width:55%}
.tool .about{flex:1;min-width:0;font:12px/16px var(--mono);color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* What the row names, as one piece: a new call, or the summary as the chain settles, comes in
   softly in its place (Reduce Motion: at once). */
.tool .face-words{display:flex;align-items:center;gap:6px;flex:1;min-width:0;animation:face-in .18s var(--ease)}
@keyframes face-in{from{opacity:0;filter:blur(2px)}}
@media (prefers-reduced-motion:reduce){.tool .face-words{animation:none}}
.tool .count{flex:none;font-size:11px;line-height:14px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.tool .failed-count{flex:none;font-size:11px;line-height:14px;color:var(--red)}
.tool .time{flex:none;margin-inline-start:auto;font-size:11px;line-height:14px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.tool .mark{flex:none;width:14px;height:14px;display:grid;place-items:center;color:var(--ink-2)}
.tool .mark svg{width:14px;height:14px}
.tool .mark.failed{color:var(--red)}
.tool .mark.waiting{color:var(--ink)}
/* A chain's steps sit at the chat's own edge, one under another; a step's row never grows past
   the column (a long command ends in an ellipsis), and an open one keeps the faintest fill. */
.tool .chain-steps{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;margin:0;padding:0;list-style:none}
.tool .chain-steps>li{min-width:0}
.tool .lx-disclosure[data-open]>button{background:var(--ov-1)}
.tool .lx-disclosure[data-open]>button:hover{background:var(--ov-2)}
.tool .exit{flex:none;font:11px/14px var(--mono);color:var(--red);font-variant-numeric:tabular-nums}
.tool .tool-thought{margin:2px 0 8px 7px;padding:2px 0 2px 12px;border-left:1px solid var(--line);max-height:240px;overflow:auto;
  color:var(--ink-2);font-size:13px;line-height:20px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.tool .chain-more{margin:2px 0 4px -8px}

/* What a step holds hangs from its mark on one hairline, flat on the window's material: In, what
   it was given, then Out (or Error), what came back, each word in a quiet column of its own.
   Text is the quiet monospaced face, wrapped; a long one holds 256 pt and scrolls inside. */
.tool .tool-body{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin:2px 0 8px 7px;padding:4px 0 4px 12px;
  border-left:1px solid var(--line);min-width:0;font-size:12px;line-height:18px;color:var(--ink-2);user-select:text;-webkit-user-select:text}
.io{display:flex;gap:8px;min-width:0}
.io-label{flex:none;width:32px;padding-top:2px;font:11px/14px var(--ui-font,var(--ui-sys));font-weight:500;color:var(--ink-3);
  user-select:none;-webkit-user-select:none}
.io-body{flex:1;display:grid;grid-template-columns:minmax(0,1fr);gap:6px;min-width:0;justify-items:start}
.io-body>*{max-width:100%}
.io-text{justify-self:stretch;margin:0;max-height:256px;overflow:auto;font:12px/18px var(--mono);color:var(--ink-2);
  white-space:pre-wrap;overflow-wrap:anywhere;overscroll-behavior:contain}
.io-text:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.io-command{color:var(--ink-3)}
.io-none{font:12px/18px var(--ui-font,var(--ui-sys));color:var(--ink-3)}
.tool .tool-more{justify-self:start;margin:0;font-family:var(--ui-font,var(--ui-sys))}

/* A file's code and a patch are the diff tab's lines (src/page/diff-lines.css), flat: a change
   carries the status tint, nothing else a colour of its own. */
.code-head{display:flex;align-items:center;gap:8px;min-width:0;font:12px/18px var(--ui-font,var(--ui-sys))}
.code-head .path-link{min-width:0;margin:0}
.diff-count{display:flex;gap:6px;font:11px/14px var(--ui-font,var(--ui-sys));font-variant-numeric:tabular-nums}
.diff-count .plus{color:var(--green)}.diff-count .minus{color:var(--red)}
.code-lines{justify-self:stretch;max-height:256px;overflow:auto;border-radius:var(--r-2);color:var(--fg);overscroll-behavior:contain}
.code-lines .dl{font-family:var(--mono)}
.code-lines .dn{padding-inline-start:0}
.code-lines .dl-code .dn{padding-inline-end:12px}
.code-lines.flowdown{--fd-fg:var(--fg);--fd-fg-faint:var(--ink-3);font-size:12px;line-height:18px}
/* The highlighter's colours alone: flowdown's own look of inline code (a fill, a corner) is not
   the line's. */
.code-lines.flowdown .dl code{margin:0;padding:0 12px 0 0;border:0;border-radius:0;background:none;font:inherit;box-shadow:none}

/* Words a call gave back read as the agent's answers do, smaller. */
.tool-text{justify-self:stretch;max-height:256px;overflow:auto}
.tool-text .flowdown{--fd-fg:var(--ink);--fd-fg-soft:var(--ink-2);--fd-fg-faint:var(--ink-2);--fd-border:var(--line);
  --fd-code-bg:transparent;--fd-font-mono:var(--mono);font-size:12px;line-height:18px}
.tool-locations{list-style:none;margin:0;padding:0;display:grid;gap:2px;justify-items:start}

/* A tool's picture: a thumbnail on a hairline, lighter under the pointer; it opens its file, or
   grows to the column's width and back. */
.tool-picture{display:block;justify-self:start;max-width:100%;padding:0;border:0;border-radius:var(--r-2);background:none;
  box-shadow:var(--hair-in);overflow:hidden;cursor:default;line-height:0;transition:opacity var(--t-out) var(--ease)}
.tool-picture img{display:block;max-width:min(100%,320px);max-height:200px;object-fit:contain}
.tool-picture[data-big] img{max-width:100%;max-height:none}
.tool-picture:hover{opacity:.86;transition:none}
.tool-picture:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
`
