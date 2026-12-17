/**
 * Optional egress proxy for councils that block cloud IP ranges.
 *
 * A few councils (Caerphilly, Pembrokeshire, Antrim and Newtownabbey) refuse
 * or rate-limit requests from serverless hosting. The original deployment
 * relayed those requests through small Supabase Edge Functions
 * (`council-proxy`, `pembrokeshire-proxy`). Their source is not part of this
 * repository yet; see README "Council proxies".
 *
 * When BINS_PROXY_BASE_URL and BINS_PROXY_KEY are both unset, the adapters
 * skip the proxy and fetch the council directly.
 *
 *   BINS_PROXY_BASE_URL  e.g. https://<project-ref>.supabase.co/functions/v1
 *   BINS_PROXY_KEY       bearer token accepted by the proxy functions
 */
export function proxyEndpoint(functionName: string): { url: string; key: string } | null {
  const base = process.env.BINS_PROXY_BASE_URL?.replace(/\/$/, '');
  const key = process.env.BINS_PROXY_KEY ?? '';
  if (!base || !key) return null;
  return { url: `${base}/${functionName}`, key };
}
