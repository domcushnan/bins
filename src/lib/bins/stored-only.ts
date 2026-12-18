// Explicit opt-in. No HTTP request can choose the data source.
export function storedOnly(code: string) {
  return (process.env.BINS_STORED_ONLY ?? '').split(',').map(x=>x.trim()).includes(code);
}
