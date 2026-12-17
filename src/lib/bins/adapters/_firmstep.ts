/**
 * Shared helpers for Granicus/Firmstep/Idox AchieveService councils.
 *
 * Many UK councils use the AchieveService self-service platform with the
 * same auth-session flow:
 *   1. GET /authapi/isauthenticated?uri=<service-uri>&hostname=<host>&...
 *      → JSON { "auth-session": "<sid>" } + Set-Cookie headers
 *   2. POST /apibroker/runLookup?id=<lookupId>&sid=<sid>&...
 *      with JSON body { formValues: { "<Form Section>": { <field>: { value } } } }
 *      → JSON with { integration: { transformed: { rows_data: { ... } } } }
 *
 * Most of these councils have no working postcode→UPRN endpoint, so the
 * lookupAddresses tier is typically a hand-rolled placeholder UX
 * ("enter your UPRN at findmyaddress.co.uk").
 */

export interface FirmstepSession {
  sid: string;
  cookies?: string;
}

interface AuthResponse { 'auth-session'?: string }

/**
 * Acquire a Firmstep auth-session.
 *
 * `baseUrl` is the council's portal origin (e.g. https://my.kirklees.gov.uk).
 * `serviceName` is the service slug used in the form path
 *   (e.g. "Bins_and_recycling___Manage_your_bins"), which the auth endpoint
 *   requires in its `uri=` query parameter.
 * `servicePath` defaults to '/service/' — pass '/en/service/' (or similar)
 *   for councils that namespace their AchieveService deployment.
 */
export async function acquireFirmstepSession(
  baseUrl: string,
  serviceName: string,
  servicePath: string = '/service/',
): Promise<FirmstepSession | null> {
  const host = new URL(baseUrl).hostname;
  const params = new URLSearchParams({
    uri: `${baseUrl}${servicePath}${serviceName}`,
    hostname: host,
    withCredentials: 'true',
  });

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/authapi/isauthenticated?${params}`, {
      headers: {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': baseUrl + '/',
      },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  let json: AuthResponse;
  try {
    json = (await res.json()) as AuthResponse;
  } catch {
    return null;
  }
  if (!json['auth-session']) return null;

  // Collect any Set-Cookie headers (rare but some councils carry session data
  // through cookies as well as the sid query param).
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookies = setCookie
    .split(',')
    .map(c => c.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

  return { sid: json['auth-session'], cookies: cookies || undefined };
}

/**
 * Build the URL for a Firmstep apibroker/runLookup call.
 */
export function firmstepLookupUrl(
  baseUrl: string,
  lookupId: string,
  session: FirmstepSession,
): string {
  const params = new URLSearchParams({
    id: lookupId,
    repeat_against: '',
    noRetry: 'false',
    getOnlyTokens: 'undefined',
    log_id: '',
    app_name: 'AF-Renderer::Self',
    _: String(Date.now()),
    sid: session.sid,
  });
  return `${baseUrl}/apibroker/runLookup?${params}`;
}

/**
 * Build headers for a Firmstep apibroker/runLookup POST.
 */
export function firmstepLookupHeaders(
  baseUrl: string,
  serviceName: string,
  session: FirmstepSession,
  servicePath: string = '/service/',
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/javascript, */*; q=0.01',
    'Origin': baseUrl,
    'Referer': `${baseUrl}${servicePath}${serviceName}`,
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (session.cookies) headers.Cookie = session.cookies;
  return headers;
}

/**
 * Extract the rows_data record from a runLookup JSON response.
 * Returns an empty object if the structure doesn't match.
 */
export function firmstepRowsData(text: string): Record<string, Record<string, unknown>> {
  try {
    const json = JSON.parse(text) as {
      integration?: { transformed?: { rows_data?: Record<string, Record<string, unknown>> } };
    };
    return json.integration?.transformed?.rows_data ?? {};
  } catch {
    return {};
  }
}
