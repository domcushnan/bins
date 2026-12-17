import { describe, expect, it } from 'vitest';
import { parseAddresses, parseCollections } from '../adapters/wakefield';

describe('wakefield parseAddresses', () => {
  it('reads the relative where-i-live links the site now emits', () => {
    const html = `
      <a data-address="0" href="/where-i-live?uprn=100000000001&amp;a=1 Example Street Exampletown ZZ1 1ZZ&amp;usrn=20000001&amp;e=400000&amp;n=420000&amp;p=ZZ1 1ZZ">1 Example Street</a>
      <a data-address="1" href="/where-i-live?uprn=100000000002&amp;a=2 Example Street Exampletown ZZ1 1ZZ&amp;usrn=20000001&amp;e=400001&amp;n=420001&amp;p=ZZ1 1ZZ">2 Example Street</a>`;
    expect(parseAddresses(html, 'ZZ1 1ZZ')).toEqual([
      { uprn: '100000000001', display: '1 Example Street Exampletown ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
      { uprn: '100000000002', display: '2 Example Street Exampletown ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
    ]);
  });

  it('still accepts absolute links', () => {
    const html = `<a href="https://www.wakefield.gov.uk/where-i-live?uprn=100000000003&amp;a=3 Example Street&amp;p=ZZ1 1ZZ">x</a>`;
    expect(parseAddresses(html, 'ZZ1 1ZZ')).toHaveLength(1);
  });
});

describe('wakefield parseCollections', () => {
  const section = (heading: string, icon: string, dates: string[]) => `
    <div class="tablet:l-col-fb-4 u-mt-10 ">
      <div>
        <div class="u-mb-4"><strong>${heading}</strong></div>
        <div class="l-col-fb-2">
          <img src="/images/icons/${icon}-bin-icon.jpg" alt="bin" class="wil-bin-icon" />
        </div>
        <div class="l-col-fb-10 u-mb-10 u-pr-4">
          <div class="u-mb-2">Next collection - ${dates[0] ?? 'n/a'}</div>
          <a class="futurecolldates">Future collections</a>
          <div class="colldates">
            <ul class="u-mt-4">
              ${dates.map(d => `<li>${d}</li>`).join('\n')}
            </ul>
          </div>
        </div>
      </div>
    </div>`;

  it('reads each bin section with its icon colour', () => {
    const html =
      section('Household waste', 'green', ['Friday, 18 December 2026', 'Friday, 1 January 2027']) +
      section('Mixed recycling', 'brown', ['Friday, 25 December 2026']);
    const out = parseCollections(html);
    expect(out.map(c => [c.date, c.bin_type, c.colour])).toEqual(
      expect.arrayContaining([
        ['2026-12-18', 'general', 'green'],
        ['2027-01-01', 'general', 'green'],
        ['2026-12-25', 'recycling', 'brown'],
      ]),
    );
    expect(out).toHaveLength(3);
  });

  it('returns nothing for a property with no scheduled collections', () => {
    const html = section('Household waste', 'green', []);
    expect(parseCollections(html)).toEqual([]);
  });
});
