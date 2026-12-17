/** Waltham Forest (E09000031) — Puppeteer-only AchieveForms iframe; never succeeded in prod. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E09000031';
export const walthamForestAdapter = plannedAdapter(
  GSS_CODE,
  'Puppeteer required (AchieveForms iframe — needs browser JS context)',
);
export { GSS_CODE as WALTHAM_FOREST_GSS_CODE };
