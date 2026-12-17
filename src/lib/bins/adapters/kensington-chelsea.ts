/** Kensington & Chelsea (E09000020) — services offline since Nov 2025 cyber-attack. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E09000020';
export const kensingtonChelseaAdapter = plannedAdapter(
  GSS_CODE,
  'RBKC digital services offline (Nov 2025 cyber-attack) — see rbkc.gov.uk/newsroom',
);
export { GSS_CODE as KENSINGTON_CHELSEA_GSS_CODE };
