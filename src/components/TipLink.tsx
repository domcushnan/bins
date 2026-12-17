import { TIP_URL } from '@/lib/site-config';

/** "Buy me a coffee" link. Renders nothing until NEXT_PUBLIC_TIP_URL is set. */
export default function TipLink({ className = 'k-link' }: { className?: string }) {
  if (!TIP_URL) return null;
  return (
    <a href={TIP_URL} className={className} target="_blank" rel="noopener noreferrer">
      ☕ Buy me a coffee
    </a>
  );
}
