//! Tool summary rows and their one timeline. The row itself is the disclosure row of
//! conversation.js; here are what sits in it and the rail what it opens hangs from.
export default `
.tool .what{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:500;white-space:nowrap}
.tool .what:has(+.about){max-width:55%}
.tool .about{flex:1;min-width:0;font:12px/16px var(--mono);color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tool .time{flex:none;margin-inline-start:auto;font-size:11px;line-height:14px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.tool .mark{flex:none;width:16px;height:16px;display:grid;place-items:center}
.tool .mark svg{width:16px;height:16px}
.tool .mark.failed{color:var(--red)}
.tool .mark.waiting{color:var(--ink)}
.tool .chain-steps{display:grid;gap:2px;margin:2px 0 4px 14px;padding:0 0 0 4px;list-style:none;border-left:.5px solid var(--line)}
.tool .tool-thought{margin:2px 8px 6px 36px;max-height:160px;overflow:auto;color:var(--ink-2);font-size:13px;line-height:20px;white-space:pre-wrap;overflow-wrap:anywhere}
.tool .chain-more{margin:2px 0 0 4px}
.tool .tool-body{margin:2px 0 6px 14px;padding:4px 0 4px 12px;border-left:.5px solid var(--line);
  font:12px/18px var(--mono);color:var(--ink-2);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
.tool-results,.tool-raw{max-height:min(240px,40vh);overflow:auto}
.tool .tool-details>button{font-family:var(--ui-font,var(--ui-sys));font-size:12px;line-height:15px;white-space:normal}
.tool .tool-more{margin:4px 0;font-family:var(--ui-font,var(--ui-sys))}
.tool-raw pre{margin:2px 0 8px;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
.tool-locations{list-style:none;margin:4px 0;padding:0;color:var(--ink-2)}
.tool-diff .add{color:var(--green)}.tool-diff .del{color:var(--red)}.tool-diff .path{color:var(--ink-2);margin-bottom:4px}
`
