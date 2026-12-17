/** Portsmouth (E06000044) — AchieveForms iframe requires browser automation. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E06000044';
export const portsmouthAdapter = plannedAdapter(
  GSS_CODE,
  'AchieveForms iframe requires browser automation (Playwright)',
);
export { GSS_CODE as PORTSMOUTH_GSS_CODE };
