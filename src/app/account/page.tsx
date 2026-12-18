import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { accountsEnabled, SESSION_COOKIE, siteOrigin } from '@/lib/bins/accounts/config';
import { userFromCookie } from '@/lib/bins/accounts/request';
import { getSavedAddress } from '@/lib/bins/accounts/store';
import BetaBadge from '@/components/BetaBadge';
import { CalendarLinks, DangerZone, PendingSave, RemoveAddressButton } from './AccountActions';
import AddressPicker from './AddressPicker';

export const metadata: Metadata = { title: 'Your account · Bin days', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  if (!accountsEnabled()) notFound();
  const jar = await cookies();
  const user = await userFromCookie(jar.get(SESSION_COOKIE)?.value);
  if (!user) redirect('/signin');
  const saved = await getSavedAddress(user.id);
  const feed = `${siteOrigin()}/api/calendar/${user.calendar_token}.ics`;

  return (
    <div className="k-page">
      <header className="k-hero k-hero--plain">
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Your account</p>
          <h1 className="k-title">Your bins, <em>remembered</em></h1>
          <p className="k-lede">Signed in as {user.email}.</p>
        </div>
      </header>

      <main className="k-main k-doc">
        <section className="k-card k-doc-card">
          <BetaBadge />
          <h2 className="k-section-title">Your address</h2>
          {saved ? (
            <>
              <p><strong>{saved.address}</strong>{saved.source === 'typed' && <>, {saved.postcode}</>}</p>
              {saved.source === 'council' ? (
                <p className="k-hint">The lookup page opens straight to this address while you&rsquo;re signed in.</p>
              ) : (
                <p className="k-note">
                  You typed this address in, so we can&rsquo;t show its bin days yet. If your council&rsquo;s list
                  has it, remove this one and pick it from the list instead.
                </p>
              )}
              <p className="k-account-row">
                {saved.source === 'council' && <Link href="/" className="k-btn">See my bins <span aria-hidden>→</span></Link>}
                <RemoveAddressButton />
              </p>
            </>
          ) : (
            <>
              <PendingSave />
              <p>Add your address so the site opens straight to your bins.</p>
              <AddressPicker />
            </>
          )}
        </section>

        {saved?.source === 'council' && (
          <section className="k-card k-doc-card">
            <h2 className="k-section-title">Add to your calendar</h2>
            <p>
              Subscribe once and your collection days appear in your calendar, kept up to date. Apple Calendar
              and Outlook remind you at 7pm the evening before. In Google Calendar, set a notification on the
              &ldquo;Bin days&rdquo; calendar.
            </p>
            <CalendarLinks feed={feed} />
            <p className="k-hint">Anyone with this link can see your collection days. If you&rsquo;ve shared it by mistake, make a new one.</p>
          </section>
        )}

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Your data</h2>
          <p>
            We keep your email, the address you save and when you agreed to the terms, nothing else. During the beta everything is free.
            If we ever add paid extras, we&rsquo;ll tell you first and nothing you use now will be taken away
            without notice.
          </p>
          <DangerZone />
        </section>
      </main>

      <footer className="k-footer">
        <span>Dates may include estimates. Check the source shown.</span>
        <span className="k-footer-links">
          <Link href="/privacy" className="k-link">Privacy</Link>
          <Link href="/" className="k-link">← Look up your bins</Link>
        </span>
      </footer>
    </div>
  );
}
