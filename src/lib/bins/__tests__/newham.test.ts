import { describe, expect, it } from 'vitest';
import { parseAddresses, parseCollections, parseNewhamDate } from '../adapters/newham';

describe('Newham adapter parsing', () => {
  it('reads dates as UK day/month/year', () => {
    expect(parseNewhamDate('18/12/2026')).toBe('2026-12-18');
    expect(parseNewhamDate('5/1/2027')).toBe('2027-01-05');
    expect(parseNewhamDate('12/18/2026')).toBeNull();
  });

  it('parses the address table', () => {
    const html = `<table>
      <tr><td>1 EXAMPLE STREET</td><td>ZZ1 1ZZ</td><td><a href="/Details/Index/100000000001">Select</a></td></tr>
      <tr><td>2 EXAMPLE STREET</td><td>ZZ1 1ZZ</td><td><a href="/Details/Index/100000000002">Select</a></td></tr>
    </table>`;
    expect(parseAddresses(html, 'ZZ1 1ZZ')).toEqual([
      { uprn: '100000000001', display: '1 EXAMPLE STREET, ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
      { uprn: '100000000002', display: '2 EXAMPLE STREET, ZZ1 1ZZ', postcode: 'ZZ1 1ZZ' },
    ]);
  });

  it('parses collection cards with UK dates', () => {
    const html = `
      <h3>Your Domestic Collection Day</h3> <!-- card -->
      <p>Next&nbsp; Friday &nbsp;18/12/2026</p><p>Previous&nbsp; Friday &nbsp;11/12/2026</p>
      <h3>Your Recycling Collection Day</h3>
      <p>Next&nbsp; Friday &nbsp;25/12/2026</p><p>Previous&nbsp; Friday &nbsp;11/12/2026</p>
      <h3>Your Food Waste Collection Day</h3>
      <p>We do not currently offer a food waste collection service to your property.</p>
      <h3>Green and Garden Waste (only available from Mar to Oct)</h3>`;
    expect(parseCollections(html)).toEqual([
      { bin_type: 'general', date: '2026-12-18', colour: 'black', frequency: 'weekly' },
      { bin_type: 'recycling', date: '2026-12-25', colour: 'blue', frequency: 'fortnightly' },
    ]);
  });
});
