import { useEffect, useRef, useState } from 'react';
import { track } from '@/shared/analytics';
import { shellLine } from '@/shared/lib/highlight';
import { useTabs } from '@/shared/lib/tabs';
import { Check, Copy, Tokens } from '@/shared/ui';
import './InstallCommand.css';

/** The install command in one frame, as a code block of the docs is: a bar with the ways in (tabs,
 *  only when there are several) and Copy, and under it the command, whole: it wraps rather than
 *  hiding its end. */
export function InstallCommand({ tabs }: { tabs: readonly (readonly [string, string])[] }) {
  const several = tabs.length > 1;
  const { shown, row, tab, panel } = useTabs(tabs.length);
  const command = tabs[shown]?.[1] ?? '';
  const [result, setResult] = useState<'Copy' | 'Copied' | 'Selected'>('Copy');
  const line = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => setResult('Copy'), [shown]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setResult('Copied');
      track('install_copied', { method: tabs[shown]?.[0] ?? '' });
    } catch {
      // Some browsers disallow clipboard writes. Leave the exact command ready for manual copy.
      if (line.current) window.getSelection()?.selectAllChildren(line.current);
      setResult('Selected');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResult('Copy'), 1600);
  };

  const copyButton = (
    <button type="button" className="install-copy" onClick={copy} aria-label="Copy the install command">
      {result === 'Copied' ? <Check /> : <Copy />}
      <span aria-live="polite">{result}</span>
    </button>
  );

  return (
    <div className={several ? 'install-box tabbed' : 'install-box'}>
      {several && (
        <div className="install-bar">
          <div {...row} className="install-tabs" aria-label="Ways to install">
            {tabs.map(([name], at) => (
              <button key={name} {...tab(at)}>
                {name}
              </button>
            ))}
          </div>
          {copyButton}
        </div>
      )}
      <div className="install" {...(several && panel(shown))}>
        <code>
          <span className="tk-prompt" aria-hidden="true">$ </span>
          <span ref={line} className="install-line">
            <Tokens line={shellLine(command, false)} />
          </span>
        </code>
        {!several && copyButton}
      </div>
    </div>
  );
}
