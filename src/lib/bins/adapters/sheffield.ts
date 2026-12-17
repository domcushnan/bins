/** Sheffield (E08000019 / E08000039) — Veolia API behind AWS Cognito auth. */
import { plannedAdapter } from '../factories/planned';

const GSS_CODE = 'E08000019';
export const sheffieldAdapter = plannedAdapter(
  GSS_CODE,
  'Veolia API requires AWS Cognito JWT (client-side only)',
);
export { GSS_CODE as SHEFFIELD_GSS_CODE };
