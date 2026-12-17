import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { accountsEnabled } from '@/lib/bins/accounts/config';
import BetaBadge from '@/components/BetaBadge';
import SignInForm from './SignInForm';

export const metadata: Metadata = { title: 'Sign in · Bin days' };
export const dynamic = 'force-dynamic';

export default function SignInPage() {
  if (!accountsEnabled()) notFound();
  return (
    <div className="k-page">
      <header className="k-hero k-hero--plain">
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Your bins, remembered</p>
          <h1 className="k-title">Sign in</h1>
          <p className="k-lede">
            Save your address so the site opens straight to your bins, and add your collection days to your calendar.
          </p>
        </div>
      </header>
      <main className="k-main k-doc">
        <section className="k-card k-doc-card">
          <BetaBadge />
          <SignInForm />
          <p className="k-hint">
            No password. We email you a link that signs you in. We only use your email for that.
            See <Link href="/privacy" className="k-link">privacy</Link>.
          </p>
        </section>
      </main>
      <footer className="k-footer">
        <span>Dates come straight from your council.</span>
        <Link href="/" className="k-link">← Look up your bins</Link>
      </footer>
    </div>
  );
}
