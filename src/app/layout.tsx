import type { Metadata } from 'next';
import './globals.css';
import Analytics from '@/components/Analytics';
import Ads from '@/components/Ads';
import { Analytics as VercelAnalytics } from '@vercel/analytics/next';

export const metadata: Metadata = {
  title: 'Bin collection days',
  description: 'Find your next bin collection day from your UK council.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        {children}
        <Analytics />
        {/* Cookieless page-view counts, no consent banner needed. */}
        <VercelAnalytics />
        <Ads />
      </body>
    </html>
  );
}
