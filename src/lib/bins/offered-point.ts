import type {BinAddress} from './types';

// Only resolve a resident's reference against the current postcode response.
// Never turn arbitrary input into a provider request.
export function offeredPoint(choices: BinAddress[], value: string) {
  const id = value.trim();
  if (!/^[1-9]\d{0,11}$/.test(id)) return;
  const matches = choices.filter(a => a.point && a.uprn === 'pm-' + id);
  return matches.length === 1 ? matches[0] : undefined;
}
