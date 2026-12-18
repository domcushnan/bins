// Explicit opt-in. No HTTP request can choose the data source.
export function storedOnly(code: string, postcode?: string) {
  if (postcode) {
    const pair = code + '/' + postcode.toUpperCase().replace(/\s/g,'');
    const selected = (process.env.BINS_STORED_POSTCODES ?? '').toUpperCase().replace(/\s/g,'').split(',');
    if (selected.includes(pair)) return true;
  }
  return (process.env.BINS_STORED_ONLY ?? '').split(',').map(x=>x.trim()).includes(code);
}
