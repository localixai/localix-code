import { useEffect, useRef, useState } from 'react';

/** What a pressed screen shows now, told by its own page (`site-turn.js` in the catalogue): the
 *  moment, none until the page came, and how many presses were on something only the app has. */
export function useMoment() {
  const page = useRef<HTMLIFrameElement>(null);
  const [now, setNow] = useState<{ moment: string | null; strays: number }>({ moment: null, strays: 0 });
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      if (event.source !== page.current?.contentWindow) return;
      const { shown, stray } = event.data ?? {};
      if (typeof shown === 'string') setNow({ moment: shown, strays: 0 });
      else if (stray === true) setNow((was) => ({ ...was, strays: was.strays + 1 }));
    };
    addEventListener('message', hear);
    // The page is served drawn: its frames may have spoken before anyone listened.
    page.current?.contentWindow?.postMessage({ where: true }, '*');
    return () => removeEventListener('message', hear);
  }, []);
  const say = (word: { show: string } | { follow: string }) => page.current?.contentWindow?.postMessage(word, '*');
  return { page, ...now, say };
}
