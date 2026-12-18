// Explicit development mode for a loopback-only Next server without Supabase.
export function localLookup() {
  return process.env.NODE_ENV === 'development' && process.env.BINS_LOCAL_LOOKUP === '1';
}
