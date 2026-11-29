//! Tool summary rows and their one timeline.
export default `
.tool :is(.tool-row,.chain-thought,.tool-details)>button,.tool-chain>button,.tool-face{display:flex;align-items:center;gap:6px;width:100%;
  min-height:28px;padding:3px 6px;border:0;border-radius:var(--r-2);background:none;color:var(--ink-2);
  font-size:13px;line-height:18px;text-align:left}
.tool :is(.tool-row,.chain-thought,.tool-details)>button:hover,.tool-chain>button:hover,
.tool :is(.tool-row,.chain-thought,.tool-details)[data-open]>button,.tool-chain[data-open]>button{background:var(--ov-1);color:var(--fg)}
.tool .chev{flex:none;width:12px;height:12px;margin-left:auto;transition:transform 180ms var(--soft)}
.tool [data-open]>button .chev,.tool[data-open]>button .chev{transform:rotate(90deg)}
.tool .what{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:500;white-space:nowrap}
.tool .what:has(+.about){max-width:55%}
.tool .about{flex:1;min-width:0;font:12px/18px var(--mono);color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tool .time{flex:none;font-size:11px;color:var(--ink-3);font-variant-numeric:tabular-nums}
.tool .mark{flex:none;width:16px;height:16px;display:grid;place-items:center}
.tool .mark svg{width:14px;height:14px}
.tool .mark.failed{color:var(--bad)}
.tool .mark.waiting{color:var(--ink)}
.tool .mark.stopped{color:var(--ink-3)}
.tool .chain-steps{display:grid;gap:2px;margin:4px 0 4px 14px;padding:0 0 0 9px;list-style:none;border-left:1px solid var(--ov-3)}
.tool .chain-thought>button{color:var(--ink-3)}
.tool .chain-thought svg{width:14px;height:14px}
.tool .tool-thought{margin:4px 8px 8px 26px;max-height:160px;overflow:auto;color:var(--ink-2);white-space:pre-wrap;overflow-wrap:anywhere}
.tool .chain-more{margin:2px 0 0 22px;width:auto;font-size:12px}
.tool .tool-body{margin:4px 0 6px 14px;padding:4px 0 4px 10px;border-left:1px solid var(--ov-3);
  font:12px/1.6 var(--mono);color:var(--ink-2);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
.tool-results,.tool-raw{max-height:min(240px,40vh);overflow:auto}
.tool .tool-details>button{min-height:24px;font:12px/16px var(--ui-font,var(--ui-sys))}
.tool-raw pre{margin:2px 0 8px;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
.tool-locations{list-style:none;margin:4px 0;padding:0;color:var(--ink-3)}
.tool-diff .add{color:var(--ok)}.tool-diff .del{color:var(--bad)}.tool-diff .path{color:var(--ink-3);margin-bottom:4px}
`
