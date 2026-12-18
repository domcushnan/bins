import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms',
  description: 'The terms for using bins.domcushnan.com and its free beta accounts.',
};

export default function TermsPage() {
  return (
    <div className="k-page">
      <header className="k-hero k-hero--plain">
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Terms</p>
          <h1 className="k-title">The small print</h1>
          <p className="k-lede">Last updated 17 December 2026.</p>
        </div>
      </header>

      <main className="k-main k-doc">
        <section className="k-card k-doc-card">
          <h2 className="k-section-title">What this is</h2>
          <p>
            Bin days (bins.domcushnan.com) is a free, independent site run by Dominic Cushnan. It looks up
            bin collection days from council services, public data, Binable and UK Bin Day and shows them in one place. It is
            not run by, or connected to, any council.
          </p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Dates can be wrong</h2>
          <p>
            We show what your council publishes, and we keep a copy for a while so we don&rsquo;t ask the
            council every time. Councils change dates, especially around bank holidays and bad weather,
            and their websites sometimes go wrong. Your council&rsquo;s own information always wins. If it
            matters, check with them.
          </p>
          <p>
            We aren&rsquo;t responsible for a missed collection, a fine, or anything else that follows
            from dates on this site being wrong, late or unavailable. Nothing in these terms limits
            anything the law doesn&rsquo;t allow us to limit.
          </p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Accounts (free beta)</h2>
          <ul>
            <li>Accounts are optional and free while the site is in beta.</li>
            <li>
              Only save an address you live at or are responsible for. If you type an address in
              yourself, make sure it&rsquo;s right: it&rsquo;s yours to keep accurate.
            </li>
            <li>Keep your calendar link to yourself. Anyone with it can see your collection days.</li>
            <li>
              The beta may change, pause or end. If we ever charge for extras, we&rsquo;ll tell you
              first, and you won&rsquo;t be charged for anything you haven&rsquo;t agreed to.
            </li>
            <li>
              You can delete your account at any time from your account page. We may close accounts
              that misuse the site.
            </li>
          </ul>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Using the site fairly</h2>
          <p>
            Use the site for your own household. Please don&rsquo;t scrape it, flood it with
            requests, or use it to get round a council&rsquo;s own limits. The site and its connector
            for AI assistants have rate limits for that reason.
          </p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Your data</h2>
          <p>
            The <Link href="/privacy" className="k-link">privacy notice</Link> explains what we keep
            and why.
          </p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Changes and law</h2>
          <p>
            We may update these terms. If a change affects your account, we&rsquo;ll ask you to agree
            again when you next sign in. These terms are governed by the law of England and Wales,
            and you can also bring a claim in the courts of the UK nation you live in.
          </p>
        </section>
      </main>

      <footer className="k-footer">
        <span>Dates may include estimates. Check the source shown.</span>
        <Link href="/" className="k-link">← Look up your bins</Link>
      </footer>
    </div>
  );
}
