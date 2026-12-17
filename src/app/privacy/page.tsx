import type { Metadata } from 'next';
import Link from 'next/link';
import TipLink from '@/components/TipLink';
import { ChangeConsentButton } from '@/components/Analytics';
import { ADSENSE_CLIENT } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What bins.domcushnan.com collects and why.',
};

export default function PrivacyPage() {
  return (
    <div className="k-page">
      <header className="k-hero k-hero--plain">
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Privacy</p>
          <h1 className="k-title">What this site keeps</h1>
        </div>
      </header>

      <main className="k-main k-doc">
        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Lookups</h2>
          <p>
            To find your bin days, your postcode goes to postcodes.io to find your council, and
            then to your council&rsquo;s own website. The collection dates for an address are
            cached so we don&rsquo;t ask the council every time. There are no accounts, and
            nothing links a lookup to you.
          </p>
          <p>
            The same applies when you use the site through an AI assistant. Your assistant&rsquo;s
            own provider handles your conversation under its own privacy policy.
          </p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Analytics cookies</h2>
          <p>
            If you press Accept on the cookie banner, Google Analytics counts visits and sets
            cookies (<code>_ga</code> and <code>_ga_*</code>) for up to two years. If you
            don&rsquo;t accept, nothing from Google loads.
          </p>
          <p>
            Separately, Vercel Web Analytics counts page views without cookies and without
            storing anything that identifies you.
          </p>
          <ChangeConsentButton />
        </section>

        {ADSENSE_CLIENT && (
          <section className="k-card k-doc-card">
            <h2 className="k-section-title">Adverts</h2>
            <p>
              Google AdSense shows adverts here to help pay for the site. Google asks for your
              consent before using cookies for adverts, and you can change that choice from the
              &ldquo;Privacy and cookie settings&rdquo; link Google adds to the page. See{' '}
              <a href="https://policies.google.com/technologies/partner-sites" className="k-link">
                how Google uses data from sites that use its services
              </a>
              .
            </p>
          </section>
        )}

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Who runs it</h2>
          <p>
            Dominic Cushnan runs this site and is registered with the Information
            Commissioner&rsquo;s Office. You can ask what is held about you, or complain to the
            ICO at ico.org.uk.
          </p>
        </section>
      </main>

      <footer className="k-footer">
        <span>Dates come straight from your council.</span>
        <TipLink />
        <Link href="/" className="k-link">← Look up your bins</Link>
      </footer>
    </div>
  );
}
