/** Argyll and Bute (S12000035) — Puppeteer-only Portal360/Drupal form; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'S12000035';
export const argyllButeAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (Portal360/Drupal form — server-side fetch returns shell HTML)',
);
export { GSS_CODE as ARGYLL_BUTE_GSS_CODE };
