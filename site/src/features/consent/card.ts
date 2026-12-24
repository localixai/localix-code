// The usage statistics card: one sentence and two equal buttons, over the page's lower corner. It
// is plain markup and a few listeners, not React, so a docs page (no React in the browser) shows
// the same card as the landing. It is a named region, not a dialog: it takes no focus at a page's
// load, blocks nothing, and is fixed, so its arrival moves nothing on the page.
import { SITE, onSite } from '@/shared/config';
import { answer, measurementId, privacySignal, resumeAnalytics, storedAnswer, type Answer } from '@/shared/analytics';

// Its own id, not 'consent': the kit page's specimen of it is a section of that name.
const CARD = 'consent-card';
/** The attribute of anything that opens the card again: the footer's "Cookie settings". */
export const OPEN = 'data-consent-open';

/** The card itself. `specimen` draws it in place, for the kit page. */
export function consentCard(copy: { notice: string; privacy?: string | undefined }, specimen = false): HTMLElement {
  const card = document.createElement('section');
  card.className = specimen ? 'consent consent-specimen' : 'consent';
  if (!specimen) card.id = CARD;
  card.setAttribute('aria-label', 'Usage statistics');
  const notice = document.createElement('p');
  notice.textContent = copy.notice;
  if (copy.privacy) {
    const privacy = document.createElement('a');
    privacy.href = onSite(copy.privacy);
    privacy.textContent = 'Privacy';
    notice.append(' ', privacy);
  }
  const actions = document.createElement('div');
  actions.className = 'consent-actions';
  actions.append(button('denied', 'No thanks'), button('granted', 'Allow'));
  card.append(notice, actions);
  return card;
}

function button(value: Answer, label: string): HTMLButtonElement {
  const made = document.createElement('button');
  made.type = 'button';
  made.className = 'action';
  made.dataset.consent = value;
  made.textContent = label;
  return made;
}

/** At a page's load: measure if this device said yes; ask if it has not answered and sent no
 *  privacy signal; open the card again from anything marked `data-consent-open`. */
export function startConsent(): void {
  const copy = SITE.analytics;
  if (!copy || !measurementId()) return;
  resumeAnalytics();
  if (!storedAnswer() && !privacySignal()) onceRead(() => show(copy, false));
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest(`[${OPEN}]`)) return;
    event.preventDefault();
    show(copy, true);
  });
}

/** Runs `ask` once the reader has gone past the first screen, or at once on a page that has no
 *  more than one: what the page is for is seen before it is asked anything. */
function onceRead(ask: () => void): void {
  const past = () => window.scrollY > window.innerHeight * 0.6;
  const short = () => document.documentElement.scrollHeight <= window.innerHeight * 1.5;
  if (past() || short()) return ask();
  const heard = () => {
    if (!past()) return;
    removeEventListener('scroll', heard);
    ask();
  };
  addEventListener('scroll', heard, { passive: true });
}

function show(copy: { notice: string; privacy?: string | undefined }, asked: boolean): void {
  let card = document.getElementById(CARD);
  if (!card) {
    card = consentCard(copy);
    document.body.append(card);
    card.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-consent]') : null;
      if (!button) return;
      answer(button.dataset.consent === 'granted' ? 'granted' : 'denied');
      card?.remove();
    });
  }
  // Asked for from the footer, the card is where the visitor's attention is: focus its first choice.
  if (asked) card?.querySelector('button')?.focus();
}
