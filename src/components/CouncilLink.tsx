import pages from '@/lib/bins/council-pages.json';

const guidance: Record<string, string> = {
  address: 'Enter your postcode and choose your address on the council site.',
  postcode: 'Have your postcode ready for the council’s lookup.',
  street: 'Search by street name on the council site.',
  council: 'Check your collection day on the council site.',
  site: 'Search for “bin collection day” on the council site.',
};

export default function CouncilLink({ code }: { code: string }) {
  const page = pages[code as keyof typeof pages];
  if (!page) return <p><a href="https://www.gov.uk/rubbish-collection-day">Find your collection service on GOV.UK</a></p>;
  return <p>{guidance[page.hint]}<br />
    <a href={page.url} target="_blank" rel="noopener noreferrer">Open council website ↗</a>
  </p>;
}
