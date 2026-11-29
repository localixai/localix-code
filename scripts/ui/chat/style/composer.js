//! The chat's composer styles, installed with the React root.
export default `
/* The field grows above its row of controls. Floating notices size themselves. */
#dock{flex:none;position:relative;padding:8px var(--chat-inset) 12px}
#dock>:is(#asks,#surface){max-width:var(--read);margin-inline:auto}
#asks{max-height:35vh;overflow:auto;overscroll-behavior:contain}
.ask{margin-bottom:8px;padding:10px var(--chat-text-inset);border:1px solid var(--surface-edge);border-radius:var(--r-4);background:var(--ov-1);animation:rise .25s var(--soft) both;overflow-wrap:anywhere}
.ask small{display:block;color:var(--ink-3);font-size:12px;line-height:16px}
.ask p{margin:2px 0 8px;font-weight:600;font-size:14px;line-height:20px}
.ask pre{margin:0 0 8px;padding:8px 10px;border-radius:var(--r-2);background:var(--ov-1);max-height:96px;overflow:auto;font:12px/1.5 var(--mono);color:var(--ink-2);white-space:pre-wrap;user-select:text;-webkit-user-select:text}
.ask .do{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.ask .btn{max-width:100%;min-height:28px;height:auto;white-space:normal}
#pills{min-width:0;display:flex;align-items:center;gap:4px}
#pills:empty{display:none}
.chip{display:inline-flex;align-items:center;gap:4px;flex:none;height:28px;padding:0 6px;border:0;border-radius:var(--r-2);
  background:transparent;color:var(--ink-2);font-size:12px;line-height:16px;cursor:default;transition:background-color .12s var(--soft),color .12s var(--soft)}
.chip:hover,.chip[aria-expanded=true]{background:var(--ov-2);color:var(--fg)}
.chip:active{background:var(--ov-3)}
.chip:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
.chip .name{font-weight:500;color:var(--fg);white-space:nowrap}
.chip .faint{flex:none;color:var(--ink-3);white-space:nowrap}
.chip .label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.chip .reasoning-label{flex:none;white-space:nowrap;color:var(--ink-2)}
.chip.mode{flex:0 1 auto;min-width:0}
.chip svg{width:14px;height:14px}
.chip svg{flex:none}
.chip svg.chev{width:10px;height:10px;color:var(--ink-3)}
.chip.loose{color:var(--warn)}
.chip.icon{width:24px;padding:0;justify-content:center}
.harness{flex:none;width:14px;height:14px;display:grid;place-items:center}
.harness svg{width:14px;height:14px}
#usage{min-width:0;display:flex;align-items:center;gap:6px;height:24px;padding:0 4px;border:0;border-radius:var(--r-2);background:transparent;color:var(--ink-2);font-size:11px;line-height:14px;font-variant-numeric:tabular-nums;cursor:default;
  transition:background-color .12s var(--soft),color .12s var(--soft)}
#usage[hidden]{display:none}
#usage:hover,#usage[aria-expanded=true]{background:var(--ov-2);color:var(--fg)}
#usage:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
/* The usage card: the context's share as a meter, then the session's totals, figures to the right. */
.panel.card{width:min(240px,calc(100vw - 16px));padding:5px 4px;user-select:text;-webkit-user-select:text}
.card .head{padding:6px 8px 3px;font-size:11px;line-height:14px;font-weight:600;color:var(--ink-2)}
.card .meter{margin:2px 8px 4px;height:4px;border-radius:2px;background:var(--ov-2);overflow:hidden}
.card .meter i{display:block;height:100%;border-radius:2px;background:var(--ink-2)}
.card dl{margin:0}
.card .kv{display:flex;align-items:center;justify-content:space-between;gap:16px;height:24px;padding:0 8px}
.card dt{color:var(--ink-2)}
.card dd{margin:0;font-variant-numeric:tabular-nums;color:var(--fg)}
.card .detail{margin:0;padding:0 8px 4px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.card .sep{height:1px;margin:5px 8px;background:var(--ov-2)}
.card .none{height:24px;padding:0 8px;line-height:24px;color:var(--ink-3)}
#usage svg{width:14px;height:14px}
.usage-meter{width:28px;height:4px;flex:none;border-radius:var(--r-pill);background:var(--ov-2);overflow:hidden}
.usage-meter i{display:block;height:100%;border-radius:inherit;background:var(--ink-2)}
.usage-readings{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.usage-readings span+span::before{content:' · '}
.surface{position:relative;display:flex;flex-direction:column;border:1px solid var(--surface-edge);border-radius:var(--r-4);background:transparent;cursor:default;
  transition:border-color var(--t-out) var(--ease)}
.surface:hover{border-color:var(--surface-hover)}
.surface:focus-within{border-color:var(--surface-focus)}
#input{display:block;min-height:44px;max-height:176px;resize:none;margin:0;padding:12px var(--chat-text-inset) 0;box-sizing:content-box;
  width:calc(100% - 2 * var(--chat-text-inset));border:0;background:transparent;outline:0;
  cursor:text;user-select:text;-webkit-user-select:text}
#input::placeholder{color:var(--ink-2);opacity:1}
.actions{display:flex;align-items:center;gap:4px;padding:4px 8px 8px;cursor:default}
#send{flex:none;margin-inline-start:auto;width:28px;height:28px;display:grid;place-items:center;padding:0;border:0;border-radius:var(--r-2);background:var(--fg);color:var(--solid);cursor:pointer;
  transition:transform .15s var(--soft),background-color .15s var(--soft),color .15s var(--soft)}
#send:hover:not(:disabled){background:color-mix(in srgb,var(--fg) 90%,transparent)}
#send:active:not(:disabled){transform:scale(.92)}
#send:disabled{background:var(--ov-1);color:var(--ink-3);cursor:default}
#send svg{width:16px;height:16px;stroke-width:2.2}
#send[data-stop] svg{width:12px;height:12px;fill:currentColor;stroke:none}
@media (max-height:460px){
  #dock{padding-block:4px 8px}
  #input{max-height:clamp(44px,24vh,176px)}
}

/* The composer's status: what keeps the chat from working (no localixd, its link gone, a
   start that failed), a strip at the top of the surface: the glyph in its tone, the words, the
   command in its own style, the reason fainter, then what to do. It opens and closes by its
   height. */
.status{display:grid;grid-template-rows:0fr;transition:grid-template-rows .26s var(--soft)}
.status[data-on]{grid-template-rows:1fr}
.status>div{overflow:hidden}
.status .row{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px 8px;padding:8px var(--chat-text-inset);border-bottom:1px solid var(--surface-edge);font-size:12px;line-height:16px;color:var(--ink-2)}
.status .row>svg{flex:none;width:14px;height:14px}
.status .row>svg.bad{color:var(--bad)}
.status .row>svg.warn{color:var(--warn)}
.status .row>svg.calm{color:var(--ink-3)}
.status .words{flex:1 1 180px;min-width:0;max-height:22vh;overflow:auto;overflow-wrap:anywhere}
.status .words b{font-weight:500;color:var(--fg)}
.status .words code{font:11.5px var(--mono);color:var(--fg)}
.status .words span{color:var(--ink-2)}
.status .acts{display:flex;flex-wrap:wrap;gap:4px;margin-inline-start:auto}
.status .acts:empty{display:none}

/* Suggestions share the field's frame and displace the transcript instead of covering it. */
.inline{max-height:min(192px,30vh);overflow-y:auto;overscroll-behavior:contain;border-bottom:1px solid var(--surface-edge);scroll-padding:4px;
  user-select:none;-webkit-user-select:none;cursor:default}
.inline[hidden]{display:none}
.inline .items{padding:4px}
.inline .item{display:flex;align-items:center;gap:8px;width:100%;padding:4px 8px;border-radius:var(--r-2);text-align:left;font-size:13px;line-height:16px;color:var(--fg);cursor:default}
.inline .item[data-active]{background:var(--ov-2)}
.inline .item>svg{width:16px;height:16px;color:var(--ink-2)}
.inline .item[data-active]>svg{color:var(--fg)}
.inline .item .caption{flex:1;min-width:0;display:flex;flex-direction:column}
.inline .item b,.inline .item .about{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inline .item b{font-weight:500}
.inline .item b mark{background:none;color:inherit;font-weight:650}
.inline .item .about{color:var(--ink-2);font-size:11px;line-height:14px}
.inline .item kbd{flex:none;visibility:hidden;font:11px/16px var(--ui-sys);color:var(--ink-2)}
.inline .item[data-active] kbd{visibility:visible}
.inline .none{margin:0;padding:8px;color:var(--ink-2);font-size:12px}
`
