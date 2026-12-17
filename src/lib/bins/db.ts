import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Lazy-initialise to avoid build-time errors when env vars aren't present.
// Configured with BINS_SUPABASE_URL and BINS_SUPABASE_SERVICE_KEY. The service
// key is server-only: never expose it to the browser.
let _client: SupabaseClient | null = null;

export function getBinsDb(): SupabaseClient {
  if (!_client) {
    const url = process.env.BINS_SUPABASE_URL;
    const key = process.env.BINS_SUPABASE_SERVICE_KEY;

    if (!url || !key) {
      // Return a dummy client so the app can build and serve graceful errors.
      // Every method returns `this` so chained calls (.eq().maybeSingle()) don't
      // throw — the chain resolves to an awaitable with a typed error.
      const err = new Error('Bins database not configured');
      const result = { data: null, error: err };
      const stub: Record<PropertyKey, unknown> = {
        then: (onFulfilled: (v: typeof result) => unknown) => Promise.resolve(onFulfilled(result)),
      };
      const handler: ProxyHandler<typeof stub> = {
        get(target, prop) {
          if (prop in target) return target[prop];
          // Any chained method returns the same proxy so .from().select().eq()… works.
          return () => new Proxy(stub, handler);
        },
      };
      return new Proxy(stub, handler) as unknown as SupabaseClient;
    }

    _client = createClient(url, key);
  }
  return _client;
}

// Convenience proxy — use binsDb.from(...) directly.
export const binsDb = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getBinsDb() as unknown as Record<PropertyKey, unknown>;
    return client[prop];
  },
});
