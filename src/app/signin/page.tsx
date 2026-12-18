import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { accountsEnabled, googleConfigured } from '@/lib/bins/accounts/config';
import { emailConfigured } from '@/lib/bins/accounts/email';
import BetaBadge from '@/components/BetaBadge';
import SignInForm from './SignInForm';

export const metadata: Metadata = { title: 'Sign in · Bin days' };
export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!accountsEnabled()) notFound();
  const { error } = await searchParams;
  const google = googleConfigured();
  // Local dev prints email links to the console, so the email form shows there too.
  const email = emailConfigured() || process.env.NODE_ENV !== 'production';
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
          <SignInForm google={google} email={email} error={error} />
          <p className="k-hint">
            No password. We only use your email address to sign you in.
            See <Link href="/privacy" className="k-link">privacy</Link>.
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
