import { TIP_URL } from '@/lib/site-config';

/** "Buy me a coffee" link. Hidden when NEXT_PUBLIC_TIP_URL is "off". */
export default function TipLink({ className = 'k-link' }: { className?: string }) {
  if (!TIP_URL) return null;
  return (
    <a href={TIP_URL} className={className} target="_blank" rel="noopener noreferrer">
      ☕ Buy me a coffee
    </a>
  );
}
