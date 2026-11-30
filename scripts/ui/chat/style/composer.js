//! The chat's composer styles, installed with the React root.
export default `
/* The field grows above its row of controls. Floating notices size themselves. */
#dock{flex:none;position:relative;padding:8px var(--chat-inset) 12px}
#dock>:is(#asks,#queue,#surface,.pills){max-width:var(--read);margin-inline:auto}
#asks{max-height:35vh;overflow:auto;overscroll-behavior:contain}
.ask{margin-bottom:8px;padding:10px var(--chat-text-inset);border:1px solid var(--surface-edge);border-radius:var(--r-4);background:var(--ov-1);overflow-wrap:anywhere}
.ask small{display:block;color:var(--ink-2);font-size:12px;line-height:15px}
.ask p{margin:2px 0 8px;font-weight:700;font-size:13px;line-height:16px}
.ask pre{margin:0 0 8px;padding:8px 10px;border-radius:var(--r-2);background:var(--ov-1);max-height:96px;overflow:auto;font:12px/18px var(--mono);color:var(--ink-2);white-space:pre-wrap;user-select:text;-webkit-user-select:text}
.ask .do{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.ask .btn{max-width:100%;min-height:24px;height:auto;white-space:normal}

/* The messages that wait for the turn to end: one line each, quiet until pointed at. */
#queue{margin-bottom:6px;padding:2px 4px;border:.5px solid var(--line);border-radius:var(--r-4)}
#queue ol{margin:0;padding:0;list-style:none}
.queued,.queue-paused{display:flex;align-items:center;gap:2px;height:28px;padding-inline-start:8px;color:var(--ink-2)}
.queued .text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.queued .btn.ico{width:24px;height:24px}
.queue-paused{gap:8px;padding-inline-end:2px;font-weight:600}
.queue-paused span{flex:1}

/* The foot row, inside the frame under the field: "+", then the chips, which fold to the room
   they have (the measuring copy is never seen), then the usage ring and Send. 28 pt, nothing
   wraps, and the model's name is the one label ever cut, at its end. */
.foot{position:relative;display:flex;align-items:center;gap:4px;min-width:0;padding:4px 8px 8px}
.foot .add{flex:none;width:24px;height:24px}
.foot .add svg{width:14px;height:14px}
.pickers{flex:1 1 0%;min-width:0;display:flex;align-items:center;gap:2px;overflow:hidden}
.pickers-measure{position:absolute;left:0;top:0;display:flex;gap:2px;width:max-content;visibility:hidden;pointer-events:none}
.pickers-measure [data-measure]{display:flex;gap:2px}
/* The pills over the composer (the branch, the changes): 22 pt buttons of the token radius with
   a faint tint at rest, so each reads as one thing; pointed at, the grey fill and the text colour
   as a chip's. Their row starts at the field's left, under its corner's curve. */
.pills{display:flex;align-items:center;gap:4px;margin-bottom:6px;padding-inline:4px;min-width:0}
.pill{display:inline-flex;align-items:center;gap:4px;flex:none;min-width:0;height:22px;padding:0 7px 0 5px;border:0;border-radius:var(--r-2);
  background:var(--ov-1);color:var(--ink-2);font-size:12px;line-height:15px;font-variant-numeric:tabular-nums;white-space:nowrap;
  transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
.pill:first-child{flex:0 1 auto}
.pill:hover{background:var(--ov-2);color:var(--fg);transition:none}
.pill:active{background:var(--ov-3)}
.pill:focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
.pill svg{flex:none;width:13px;height:13px}
.pill .name{min-width:0;max-width:240px;overflow:hidden;text-overflow:ellipsis}
.pill .add{color:var(--green)}
.pill .del{color:var(--red)}
/* A chip: a pop-up button of the foot row; 24 pt, its words in Callout, its pictures 14 pt (the
   agent's mark 16 pt), one chevron; no fill at rest, a grey one pointed at and while open. */
.chip{display:inline-flex;align-items:center;gap:4px;flex:none;height:24px;padding:0 6px;border:0;border-radius:var(--r-2);
  background:transparent;color:var(--ink-2);font-size:12px;line-height:15px;white-space:nowrap;
  transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
.chip:hover,.chip[aria-expanded=true]{background:var(--ov-2);color:var(--fg);transition:none}
.chip:active{background:var(--ov-3)}
.chip svg{flex:none;width:14px;height:14px}
.chip svg.loose{color:var(--orange)}
.chip .name{min-width:0;font-weight:500;color:var(--fg);overflow:hidden;text-overflow:ellipsis}
.chip .think{flex:none;color:var(--ink-2)}
.chip.model{flex:0 1 auto;min-width:0}
.chip.model .harness,.chip.model .harness svg{width:16px;height:16px}
.harness{flex:none;width:14px;height:14px;display:grid;place-items:center}
.harness svg{width:14px;height:14px}

/* The usage: a still ring of the share used and the share in figures, in the tone of how full;
   the plan's share (no context figure) has a dashed track. */
#usage{flex:none;display:flex;align-items:center;gap:4px;height:24px;padding:0 6px;border:0;border-radius:var(--r-2);background:transparent;color:var(--ink-2);font-size:12px;line-height:15px;font-variant-numeric:tabular-nums;
  transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
#usage:hover,#usage[aria-expanded=true]{background:var(--ov-2);transition:none}
#usage:active{background:var(--ov-3)}
#usage[data-tone=high]{color:var(--orange)}
#usage[data-tone=full]{color:var(--red)}
#usage svg{width:14px;height:14px}
.ring-meter :is(circle,path){fill:none;stroke-width:2;stroke-linecap:butt}
.ring-meter .left{stroke:var(--ov-3)}
.ring-meter[data-plan] .left{stroke:var(--ov-4);stroke-dasharray:1.5 1.5}
/* The usage card: the context as a meter, the last turn and this chat's totals, figures to the
   right, then the plan's windows; Compact Now at its foot when the agent offers it. */
.panel.card{width:min(240px,calc(100vw - 16px));padding:4px;user-select:text;-webkit-user-select:text}
.card .head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:24px;margin:0;padding:2px 8px 0;font-size:11px;line-height:14px;font-weight:600;color:var(--ink-2)}
.card .usage-refresh.btn.ico{width:20px;height:20px}
.card .usage-refresh svg{width:14px;height:14px}
.card .do{display:flex;justify-content:flex-end;padding:4px}
.card .meter{margin:2px 8px 4px;height:4px;border-radius:var(--r-pill);background:var(--ov-2);overflow:hidden}
.card .meter i{display:block;height:100%;border-radius:inherit;background:var(--ink-2)}
.card dl{margin:0}
.card .kv{display:flex;align-items:center;justify-content:space-between;gap:16px;height:24px;padding:0 8px}
.card dt{color:var(--ink-2)}
.card dd{margin:0;font-variant-numeric:tabular-nums;color:var(--fg)}
.card .detail{margin:0;padding:0 8px 4px;color:var(--ink-2);font-variant-numeric:tabular-nums}

/* The composer: on the window's material, with no fill; pointing and focus change its border. */
.surface{position:relative;display:flex;flex-direction:column;border:1px solid var(--surface-edge);border-radius:var(--r-4);background:transparent;
  transition:border-color var(--t-out) var(--ease)}
.surface:hover{border-color:var(--surface-hover)}
.surface:focus-within{border-color:var(--surface-focus)}
/* Two lines to begin with, then up to the greatest height, which a short window lowers. */
#input{display:block;width:100%;min-height:54px;max-height:min(200px,35vh);resize:none;margin:0;padding:10px var(--chat-text-inset) 4px;
  border:0;background:transparent;outline:0;font-size:13px;line-height:20px;overflow-y:auto;
  cursor:text;user-select:text;-webkit-user-select:text}
#input::placeholder{color:var(--ink-2);opacity:1}
/* Send: the place's one accent. Off, a grey fill and a quiet glyph; it never grows or shrinks. */
#send{flex:none;margin-inline-start:auto;border-radius:var(--r-2)}
#send:disabled{background:var(--ov-2);color:var(--ink-3);filter:none}
#send[data-state=stop] svg path{fill:currentColor}
@media (max-height:460px){#dock{padding-block:4px 8px}}

/* The composer's status: what keeps the chat from working (no localixd, its link gone, a
   start that failed), a strip at the top of the surface: the glyph in its tone, the words, the
   command in its own style, the reason fainter, then what to do. It opens and closes by its
   height. */
.status{display:grid;grid-template-rows:0fr;transition:grid-template-rows .26s var(--soft)}
.status[data-on]{grid-template-rows:1fr}
.status>div{overflow:hidden}
.status .row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:8px var(--chat-text-inset);border-bottom:.5px solid var(--line);font-size:12px;line-height:15px;color:var(--ink-2)}
.status .row>svg{flex:none;width:14px;height:14px}
.status .row>svg.bad{color:var(--red)}
.status .row>svg.warn{color:var(--orange)}
/* What it says is one line, as long as it is: it scrolls sideways (.across), its edges fading
   where more is past them, so the row keeps one height and its buttons their place. */
.status .words{flex:1 1 0;min-width:0;white-space:nowrap}
.status .words b{font-weight:500;color:var(--fg)}
.status .words code{font:12px/15px var(--mono);color:var(--fg)}
.status .acts{flex:none;display:flex;gap:4px;margin-inline-start:auto}
.status .acts:empty{display:none}
.status .progress{flex:1 0 100%;height:2px;margin:2px 0 0 22px;border-radius:1px;background:var(--ov-2);overflow:hidden}
.status .progress i{display:block;height:100%;background:var(--ink-3);transition:width .4s var(--soft)}
@media (prefers-reduced-motion:reduce){.status .progress i{transition:none}}

/* Suggestions share the field's frame and displace the transcript instead of covering it. Each
   is one 28 pt line: its picture, its name with the part typed in bold, and what it is at the
   right; the keyboard's and the pointer's pick is the accent, as in the system's menus. */
.inline{max-height:min(240px,40vh);overflow-y:auto;overscroll-behavior:contain;border-bottom:.5px solid var(--line);scroll-padding:4px;
  user-select:none;-webkit-user-select:none}
.inline[hidden]{display:none}
.inline .items{padding:4px}
.inline .item{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 8px;border-radius:var(--r-2);text-align:left;font-size:13px;line-height:16px;color:var(--fg)}
.inline .item[data-active]{background:var(--acc-sel);color:var(--on-sel)}
.inline .item>svg{width:16px;height:16px;color:var(--ink-2)}
.inline .item .name{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inline .item .name b{font-weight:700}
.inline .item .about{flex:0 1 auto;max-width:45%;color:var(--ink-2);font-size:11px;line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inline .item[data-active] :is(svg,.about){color:inherit}
.inline .none{margin:0;padding:6px 8px;color:var(--ink-2)}
`
