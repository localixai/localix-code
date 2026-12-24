import type { Device } from '@/shared/config';

/** The device the page is read on, from what the browser says of itself. */
export function reader(): Device {
  const browser = navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } };
  if (browser.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(browser.userAgent)) return 'phone';
  const says = browser.userAgentData?.platform || browser.platform || browser.userAgent;
  // An iPad says it is a Mac: it is the one with a touch screen.
  if (/mac/i.test(says)) return browser.maxTouchPoints > 1 ? 'phone' : 'mac';
  if (/win/i.test(says)) return 'windows';
  return /linux|x11/i.test(says) ? 'linux' : 'other';
}
