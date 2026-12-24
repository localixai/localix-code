import { type KeyboardEvent, useId, useRef, useState } from 'react';

/** A row of tabs as one stop of the keyboard, the arrows, Home and End moving between them
 *  (WAI-ARIA's tabs): which is shown, and what the row, a tab and its panel take. */
export function useTabs(count: number) {
  const [shown, setShown] = useState(0);
  const row = useRef<HTMLDivElement>(null);
  const id = useId();
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : step && (shown + step + count) % count;
    if (to === undefined) return;
    event.preventDefault();
    setShown(to);
    row.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[to]?.focus();
  };
  return {
    shown,
    show: setShown,
    row: { ref: row, role: 'tablist', onKeyDown } as const,
    tab: (at: number) => ({ type: 'button', role: 'tab', id: `${id}-tab-${at}`, 'aria-selected': at === shown, 'aria-controls': `${id}-panel-${at}`, tabIndex: at === shown ? 0 : -1, onClick: () => setShown(at) }) as const,
    panel: (at: number) => ({ role: 'tabpanel', id: `${id}-panel-${at}`, 'aria-labelledby': `${id}-tab-${at}`, hidden: at !== shown }) as const,
  };
}
