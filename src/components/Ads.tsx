import Script from 'next/script';
import { ADSENSE_CLIENT } from '@/lib/site-config';

/**
 * Google AdSense Auto ads: Google chooses where ads go, so no page needs an
 * ad slot. Consent for UK visitors is handled by Google's own consent message
 * (AdSense > Privacy & messaging), which must be published before ads go live.
 */
export default function Ads() {
  if (!ADSENSE_CLIENT) return null;
  return (
    <Script
      id="adsense"
      async
      strategy="afterInteractive"
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`}
    />
  );
}
