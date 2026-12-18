/**
 * Councils whose lookup flow saves something on the council's side (a form
 * submission, a case, a saved address) rather than only reading. The
 * background sweep runs every 15 minutes, so these are swept at most once a
 * day to avoid filling the council's system with test records.
 */
export const WRITES_ON_LOOKUP: Record<string, string> = {
  // Netcall Liberty Create: submitting the chosen address logs a record.
  E07000099: 'North Hertfordshire',
  // RenderForm self-service: the schedule step submits the form ("Submission
  // Complete"). South Kesteven uses the same platform and flow.
  E07000176: 'Rushcliffe',
  E07000141: 'South Kesteven',
  // Netcall Create: the "Search for bin collection dates" step saves the
  // property's containers as records at the council.
  E07000078: 'Cheltenham',
  // Netcall Liberty Create: each schedule fetch submits the form and
  // creates a record (added with the batch 8 East Midlands adapters).
  E07000173: 'Gedling',
  // Ebase form shows a "saved" notice on each lookup; probably session state
  // only, but listed to be safe (added with the batch 8 East adapters).
  E07000107: 'Dartford',
  // Salesforce screen flow ("waste collection enquiry"): the dates step asks
  // the server to commit pending database work and the flow declares case and
  // contact outputs, so it very likely saves a record. Same flow for all three.
  E07000079: 'Cotswold',
  E07000080: 'Forest of Dean',
  E07000181: 'West Oxfordshire',
  // RenderForm: Derbyshire Dales' schedule step ends on "Submission Complete".
  // Broxtowe's runs the same platform's form to a details step; listed to be safe.
  E07000035: 'Derbyshire Dales',
  E07000172: 'Broxtowe',
  // RenderForm: Torbay's schedule step ends on "Submission Complete".
  E06000027: 'Torbay',
};

export const WRITE_ON_LOOKUP_MIN_INTERVAL_MS = 24 * 3600 * 1000;

/** True if this council may be swept now, given when it was last swept. */
export function sweepAllowed(gss_code: string, lastSweptAt: number | undefined, now = Date.now()): boolean {
  if (!(gss_code in WRITES_ON_LOOKUP)) return true;
  return lastSweptAt === undefined || now - lastSweptAt >= WRITE_ON_LOOKUP_MIN_INTERVAL_MS;
}
