import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { accountsEnabled } from '@/lib/bins/accounts/config';
import ConfirmButton from './ConfirmButton';

export const metadata: Metadata = { title: 'Sign in · Bin days', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default function ConfirmPage() {
  if (!accountsEnabled()) notFound();
  return (
    <div className="k-page">
      <header className="k-hero k-hero--plain">
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Nearly there</p>
          <h1 className="k-title">Sign in to Bin days</h1>
        </div>
      </header>
      <main className="k-main k-doc">
        <section className="k-card k-doc-card">
          <ConfirmButton />
        </section>
      </main>
    </div>
  );
}
