import { useEffect, useRef, useState } from 'react';
import { track } from '@/shared/analytics';
import { SITE, onSite, type Way } from '@/shared/config';
import { rich } from '@/shared/lib/rich';
import { useTabs } from '@/shared/lib/tabs';
import { Action, Check, Copy } from '@/shared/ui';
import { reader } from './reader';
import './Get.css';

/** Every way to have the product: a tab a place, under it the one thing to do there and a line of
 *  what it needs. The tab of the reader's own device is shown first, found once the page runs. */
export function Get({ ways }: { ways: Way[] }) {
  const { show, ...tabs } = useTabs(ways.length);
  useEffect(() => {
    const at = ways.findIndex((way) => way.on?.includes(reader()));
    if (at > 0) show(at);
  }, [ways, show]);
  return (
    <div className="get">
      <div {...tabs.row} className="get-tabs" aria-label={`Get ${SITE.name} for`}>
        {ways.map((way, at) => (
          <button key={way.name} {...tabs.tab(at)}>
            {way.name}
          </button>
        ))}
      </div>
      {ways.map((way, at) => (
        <div key={way.name} {...tabs.panel(at)} className="get-panel">
          {'command' in way ? (
            <Command name={way.name} text={way.command} />
          ) : (
            <Action href={onSite(way.action.href)} filled>
              {way.action.label}
            </Action>
          )}
          <p>{rich(way.text)}</p>
        </div>
      ))}
    </div>
  );
}

/** A command to run, the whole of it the button that copies it. */
function Command({ name, text }: { name: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const line = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      track('install_copied', { method: name });
    } catch {
      // A browser that does not let a page copy leaves the command selected, to copy by hand.
      if (line.current) window.getSelection()?.selectAllChildren(line.current);
    }
  };
  return (
    <button type="button" className="get-command" onClick={copy} aria-label={copied ? 'Copied' : `Copy the command: ${text}`}>
      <code ref={line}>{text}</code>
      {copied ? <Check /> : <Copy />}
    </button>
  );
}
