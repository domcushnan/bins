/**
 * Public site settings. These IDs ship in every page, so they are not secrets.
 * Each feature stays off until its value is set in Vercel.
 */

const ADSENSE_RE = /^ca-pub-\d{10,20}$/;

/** Google AdSense publisher ID, e.g. ca-pub-1234567890123456. */
export const ADSENSE_CLIENT = ADSENSE_RE.test(process.env.NEXT_PUBLIC_ADSENSE_CLIENT ?? '')
  ? (process.env.NEXT_PUBLIC_ADSENSE_CLIENT as string)
  : '';

/** "Buy me a coffee" page, e.g. https://buymeacoffee.com/yourname. */
export const TIP_URL = (() => {
  const raw = process.env.NEXT_PUBLIC_TIP_URL ?? '';
  try {
    return new URL(raw).protocol === 'https:' ? raw : '';
  } catch {
    return '';
  }
})();
