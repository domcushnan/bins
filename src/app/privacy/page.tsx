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
            usually to the council’s website. We cache dates to reduce repeated requests.
            In Sunderland we send your postcode and selected property reference to the council’s waste dashboard. If it is unavailable, choosing an open map address shares its number, street, postcode and property reference with UK Bin Day.
            For Fenland, we send your postcode and then the selected property’s app reference to Imactivate, the Fenland Bins app provider.
            Property maps use OpenStreetMap tiles. For maps using UK Bin Day we also show numbered addresses where open building data matches a single property point. Selecting a listed home sends the property reference and postcode to UK Bin Day. When you request dates for a map point labelled UK Bin Day we send its property reference and your search postcode to <a href="https://ukbinday.co.uk/about">UK Bin Day</a>.
            For Lancaster, Mid Sussex, Surrey Heath, Waverley and Woking, choosing a numbered home matched from OpenStreetMap and OS Open UPRN shares its house number, postcode and property reference with UK Bin Day.
            For Bassetlaw, Boston, Breckland, Caerphilly, Canterbury, Castle Point, Dartford, East Ayrshire, East Staffordshire, Gateshead, Gosport, Harborough, Hart, Northumberland, Oadby and Wigston, Tower Hamlets, Pendle, Rossendale, Stirling, Stockton-on-Tees, Swale, Tonbridge and Malling, Westminster and Wigan, choosing a listed home sends its number, street, postcode and property reference to UK Bin Day. In Westminster we also send the street reference from the council directory. In Rossendale, choosing a calendar manually keeps your street and house number private.
            For Hillingdon, Islington, Lewisham, the Vale of Glamorgan and Trafford, choosing an address also shares its property reference and postcode with UK Bin Day unless you choose the council timetable alone.
            Where offered, weekday estimates do not require a property reference.
          </p>
          <p>
            In northern Buckinghamshire, pressing Check weekday sends the selected property reference directly from your browser to ArcGIS. ArcGIS receives your IP address. The tab keeps the last successful reference and weekday in memory for up to an hour. Choose your usual weekday manually to skip this request.
          </p>
          <p>
            In Brighton &amp; Hove we use your postcode to find numbered homes on the council form when no open list is available. We do not store that council list. For a new calendar we match the exact address on the form. You can save your selected house or flat and dates on this device. Checking for changes uses the same council service.
          </p>
          <p>
            If you opt into a Binable calendar check, we send the house number,
            street, postcode, city and country to <a href="https://binable.app/en/privacy">Binable</a>.
            Binable may pass the address to its collection provider. Bins reuses dates for an hour
            using a keyed hash of the address. This lookup does not save an address to your account.
            If you choose to save dates on this device, the browser stores one address or selected map reference, postcode and dates.
            Choosing the same home again may reuse that copy for up to an hour. If a lookup is rate limited, returns only a link or fails to connect, we can show the matching saved dates for up to 24 hours from the original check, with a warning. Select “Check for changes” to request a refresh. Anyone using this browser can see them. Choose “Forget this home” to remove the copy.
            It expires 24 hours after lookup and is cleared when you return to the search page.
          </p>
          <p>
            If you opt into the separate WhenIsBins check, we share your postcode and then the
            property you select or enter with <a href="https://whenisbins.com/termsandconditions">WhenIsBins</a>.
            It may contact your council and retain a calendar. We do not add those details to your account.
          </p>
          <p>
            The same applies when you use the site through an AI assistant. Your assistant&rsquo;s
            own provider handles your conversation under its own privacy policy.
          </p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Accounts (free beta)</h2>
          <p>
            Signing in is optional. If you do, we keep your email address, the one address you
            choose to save, and the date you agreed to the terms. We use them to sign you in, to
            open the site straight to your bins and to build your private calendar feed. Your
            calendar feed shows your council and collection days, but not your address. Our lawful
            basis is providing the service you asked for.
          </p>
          <p>
            If you sign in with Google, Google tells us your email address and nothing else from
            your Google account. If you sign in by email link, the email is sent by Resend. Both
            may process your email address outside the UK under standard contractual safeguards.
            Your account data is stored with Supabase. A sign-in cookie (<code>bins_session</code>) keeps you signed in for up to 90
            days; it is needed for the account to work, so it doesn&rsquo;t need consent.
          </p>
          <p>
            You can delete your account at any time from your account page. That removes your email
            and saved address straight away. Unused sign-in links are deleted within a day of expiring.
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
        <span>Dates may include estimates. Check the source shown.</span>
        <TipLink />
        <Link href="/" className="k-link">← Look up your bins</Link>
      </footer>
    </div>
  );
}
