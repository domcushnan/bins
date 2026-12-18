// My Richmond returns a server-rendered address selector and a household report.
// Use the site's form and fresh session fields for each property selection.
import { load } from 'cheerio';
import { dedupeCollections, normalisePostcode, parseUkDate } from '../parsing';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';

export const GSS_CODE = 'E09000027';
export { GSS_CODE as RICHMOND_GSS_CODE };
const portal = 'https://www.richmond.gov.uk/myrichmond';

export function richmondDates(html:string) {
  const $ = load(html);
  const out:BinCollection[] = [];
  $('main ul').each((_,ul)=>{
    const label = $(ul).prev().text().trim().replace(/\s+/g,' ');
    if (!label || label.length>120 || /book|no collection|tree collection|contract/i.test(label)) return;
    const types: BinCollection['bin_type'][] = [];
    if (/recycl/i.test(label)) types.push('recycling');
    if (/rubbish|refuse/i.test(label)) types.push('general');
    if (/food/i.test(label)) types.push('food');
    if (/garden waste/i.test(label)) types.push('garden');
    $(ul).children('li').each((_,li)=>{
      const raw = $(li).text().trim().replace(/\s+/g,' ');
      if (!/^(?:[a-z]+ )?\d{1,2} [a-z]+ \d{4}$/i.test(raw)) return;
      const date = parseUkDate(raw);
      if (date) for (const bin_type of types) {
        out.push({bin_type,date,frequency:'unknown',colour:'unknown',notes:label});
      }
    });
  });
  return dedupeCollections(out);
}

async function search(raw:string) {
  const postcode = normalisePostcode(raw);
  const jar = new Map<string,string>();
  async function visit(url:string,body?:URLSearchParams) {
    const cookie = Array.from(jar,([k,v])=>k+'='+v).join('; ');
    const res = await fetch(url,{method:body?'POST':'GET',body,headers:cookie?{cookie}:{},
      signal:AbortSignal.timeout(12000),cache:'no-store'});
    if (!res.ok) throw new Error('Richmond form unavailable');
    for (const c of res.headers.getSetCookie()) {
      const [k,...v]=c.split(';')[0].split('=');
      jar.set(k,v.join('='));
    }
    return res.text();
  }
  const start = load(await visit(portal));
  const form = start('input[name=postcode]').closest('form');
  if (!form.length) throw new Error('Richmond postcode form changed');
  const query = new URLSearchParams(form.serialize());
  query.set('postcode',postcode);
  query.set('findproperty',form.find('[name=findproperty]').attr('value') || 'Get details');
  const $ = load(await visit(portal + '?' + query));
  const select = $('select[name=UPRN]');
  const rows:BinAddress[] = [];
  select.find('option').each((_,el)=>{
    const uprn=$(el).attr('value') || '';
    const display=$(el).text().trim().replace(/\s+/g,' ');
    if (/^\d{4,12}$/.test(uprn) && display) rows.push({postcode,uprn,display});
  });
  return {rows, async choose(uprn:string) {
    if (!rows.some(r=>r.uprn===uprn)) throw new Error('Address not offered at this postcode');
    const form=select.closest('form');
    const body=new URLSearchParams(form.serialize());
    body.set('UPRN',uprn);
    body.set('propertyidentified',form.find('[name=propertyidentified]').attr('value') || 'Select');
    return richmondDates(await visit(portal,body));
  }};
}

export const richmondAdapter:BinAdapter = {
  async lookupAddresses(pc) {return (await search(pc)).rows;},
  async getCollections(address) {return (await search(address.postcode)).choose(address.uprn);},
};
