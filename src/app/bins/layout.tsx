import type { ReactNode } from 'react';

export const metadata = {
  title: 'Bin collection days',
  description: 'Look up your bin collection schedule by postcode.',
};

export default function BinsLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
