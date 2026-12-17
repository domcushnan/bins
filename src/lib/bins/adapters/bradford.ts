/** Bradford (E08000032) — Puppeteer-only JS-driven address picker; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E08000032';
export const bradfordAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (JS-driven address picker / iframe)',
);
export { GSS_CODE as BRADFORD_GSS_CODE };
